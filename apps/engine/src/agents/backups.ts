import { RERUN_CONNECTION_ID, type BoxDefaultModel, type ProviderSwitch } from '@rerun/contracts'
import { boxHasCredits } from '../brand/brand.js'
import { readBoxBackups } from '../connections/backups.js'
import { claimCredentialRetry, claimSignedOutAnnouncement, isAccountSuspended, isCredentialRejected, isPlanEnded } from '../connections/credential-rejections.js'
import { isPlanLimitLatched, spentPlanWindow } from '../connections/plan-limits.js'
import { findConnection } from '../connections/registry.js'
import { isBudgetLatched } from '../runtime/budget-latch.js'
import { sendNotification } from '../runtime/notify.js'
import { defaultModelOf, isUsable, resolveRunModel, type RunModel } from './availability.js'
import type { ModelOverride } from './providers.js'
import type { LoadedAgent } from './types.js'

// A coworker's own chain when it set one (empty included: it wants none), the box's otherwise. The
// Rerun credit stays the box's switch whichever chain is read, and stays off where the organization
// closed the credits.
export type OwnBackups = readonly BoxDefaultModel[] | null

async function chainOf(own: OwnBackups): Promise<{ backups: readonly BoxDefaultModel[]; rerunCreditLastResort: boolean }> {
    const box = await readBoxBackups()
    return { backups: own ?? box.backups, rerunCreditLastResort: box.rerunCreditLastResort && boxHasCredits() }
}

export const triedModelKey = (connectionId: string, model: string): string => `${connectionId}:${model}`

// How a turn moved off what it ran on. `triedModels`: only the pairs already tried are skipped, so
// another model of the same key, or the same model on another key, can take over (after a failed
// model, or a signed-out account). Without it, a connection already tried is skipped whatever its
// model, since a limit belongs to the subscription. `credit`: whether the Rerun credit may close the
// chain, after a limit by default. `sameModelAs`: what a signed-out account ran, tried first on another
// connection of the chain from the same provider that serves that model, before the chain's order.
type PickOptions = { triedModels?: ReadonlySet<string>; credit?: boolean; sameModelAs?: RunModel }

// The next model a turn can move to: the listed backups in their order, then the Rerun credit when the
// owner switched it on (it is spent once no plan can answer, never for a model that failed). A
// connection at its limit, or whose provider turned its credential away, is skipped either way: the
// turn would only fail on another error.
export async function pickBackup(tried: ReadonlySet<string>, own: OwnBackups, { triedModels, credit = !triedModels, sameModelAs }: PickOptions = {}): Promise<RunModel | null> {
    const { backups, rerunCreditLastResort } = await chainOf(own)
    const wasTried = (connectionId: string, model: string) => (triedModels ? triedModels.has(triedModelKey(connectionId, model)) : tried.has(connectionId))
    const free = (connectionId: string, model: string) => !wasTried(connectionId, model) && !isPlanLimitLatched(connectionId, Date.now(), model) && !isCredentialRejected(connectionId)
    if (sameModelAs) {
        for (const connectionId of new Set(backups.map(backup => backup.connectionId))) {
            if (connectionId === sameModelAs.connection?.id || !free(connectionId, sameModelAs.model)) continue
            const connection = await findConnection(connectionId)
            if (connection?.config.provider === sameModelAs.provider && isUsable(connection, sameModelAs.model)) return { connection, provider: connection.config.provider, model: sameModelAs.model }
        }
    }
    for (const backup of backups) {
        if (!free(backup.connectionId, backup.model)) continue
        const connection = await findConnection(backup.connectionId)
        if (connection && isUsable(connection, backup.model)) return { connection, provider: connection.config.provider, model: backup.model }
    }
    if (!credit || !rerunCreditLastResort || tried.has(RERUN_CONNECTION_ID)) return null
    const rerun = await findConnection(RERUN_CONNECTION_ID)
    if (!rerun) return null
    const model = defaultModelOf(rerun)
    return isUsable(rerun, model) && !isBudgetLatched(model) ? { connection: rerun, provider: rerun.config.provider, model } : null
}

// How the chain is searched once a turn failed for `reason` on `failedOn`.
export function backupSearchAfter(reason: SwitchReason, triedModels: ReadonlySet<string>, failedOn: RunModel): PickOptions {
    if (reason === 'limit') return {}
    if (reason === 'error') return { triedModels }
    return { triedModels, credit: true, sameModelAs: failedOn }
}

export async function hasBackups(own: OwnBackups): Promise<boolean> {
    const { backups, rerunCreditLastResort } = await chainOf(own)
    return backups.length > 0 || rerunCreditLastResort
}

// Why the pair a run asked for cannot serve it: its subscription is out, or its provider signed it out.
export type AskedOut = 'limit' | 'signedOut'

// What a run is served on: the pair it asked for, or a backup while that pair's subscription is out or
// signed out. `askedOut` tells a subscription that came back from one still out with no backup free to
// take over, or a signed-out account a run tries again (`retry`, see SIGNED_OUT_RETRY_MS).
export async function servedRunModel(agent: Pick<LoadedAgent, 'config' | 'resolved'>, override?: ModelOverride, { retry = false, backups = true } = {}): Promise<{ served: RunModel; asked: RunModel; askedOut: AskedOut | null }> {
    const asked = await resolveRunModel(agent, override)
    const connectionId = asked.connection?.id
    if (!connectionId || connectionId === RERUN_CONNECTION_ID) return { served: asked, asked, askedOut: null }
    if (isCredentialRejected(connectionId) && retry && claimCredentialRetry(connectionId)) return { served: asked, asked, askedOut: 'signedOut' }
    const askedOut: AskedOut | null = isCredentialRejected(connectionId) ? 'signedOut' : isPlanLimitLatched(connectionId, Date.now(), asked.model) ? 'limit' : null
    if (!askedOut || !backups) return { served: asked, asked, askedOut }
    const backup = await pickBackup(new Set([connectionId]), agent.config.backups, backupSearchAfter(askedOut, new Set(), asked))
    return { served: backup ?? asked, asked, askedOut }
}

function endOf(run: RunModel): ProviderSwitch['from'] {
    return { connectionId: run.connection?.id ?? RERUN_CONNECTION_ID, provider: run.provider, model: run.model, name: run.connection?.config.name ?? run.provider }
}

const samePair = (end: ProviderSwitch['to'], run: RunModel): boolean => end.connectionId === (run.connection?.id ?? RERUN_CONNECTION_ID) && end.model === run.model

// A limit is the reason a line states by saying none, as every line did before there was another.
export type SwitchReason = NonNullable<ProviderSwitch['reason']>

function turnedAwayFor(connectionId: string): Pick<ProviderSwitch, 'suspended' | 'planEnded'> {
    if (isAccountSuspended(connectionId)) return { suspended: true }
    return isPlanEnded(connectionId) ? { planEnded: true } : {}
}

export function switchedTo(from: RunModel, to: RunModel, reason: SwitchReason = 'limit'): ProviderSwitch {
    if (reason !== 'limit') return { kind: 'switch', from: endOf(from), to: endOf(to), resetsAt: null, reason, ...(reason === 'signedOut' && from.connection ? turnedAwayFor(from.connection.id) : {}) }
    const resetsAt = from.connection ? (spentPlanWindow(from.connection.id, from.model)?.resetsAt ?? null) : null
    return { kind: 'switch', from: endOf(from), to: endOf(to), resetsAt }
}

// The line a turn opens with, if any. A conversation already on this backup says nothing again; one
// that ran on a backup and is now served by the subscription it left says it is back, unless that
// subscription is still out and only serves the turn because no backup is free. `last` never is a
// move after a model that failed (`lastProviderSwitch`): nothing says such a model is back.
// A backup of a signed-out account serves the model each turn asks for: a line already saying the
// account moved to that connection stands whatever the model.
export function switchOpeningTurn(asked: RunModel, served: RunModel, last: ProviderSwitch | null, askedOut: AskedOut | null): ProviderSwitch | undefined {
    const stands = (end: ProviderSwitch['to']) => samePair(end, served) || (askedOut === 'signedOut' && last?.reason === 'signedOut' && last.from.connectionId === asked.connection?.id && end.connectionId === served.connection?.id)
    if (served !== asked) return last?.kind === 'switch' && stands(last.to) ? undefined : switchedTo(asked, served, askedOut ?? 'limit')
    if (askedOut || last?.kind !== 'switch' || last.from.connectionId !== served.connection?.id || samePair(last.to, served)) return undefined
    const back: ProviderSwitch = { kind: 'back', from: last.to, to: endOf(served), resetsAt: null }
    return last.reason === 'signedOut' ? { ...back, reason: 'signedOut' } : back
}

// The hub hears once per sign-out that a backup now serves the account's runs: no run fails, so
// nothing else asks the admins to sign in again.
export function announceSignedOut(from: RunModel): void {
    if (from.connection && claimSignedOutAnnouncement(from.connection.id)) void sendNotification({ event: 'box.connection.signed_out', kind: 'info', agentId: null, message: from.provider })
}
