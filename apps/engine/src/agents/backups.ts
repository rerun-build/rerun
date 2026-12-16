import { RERUN_CONNECTION_ID, type BoxDefaultModel, type ProviderSwitch } from '@rerun/contracts'
import { readBoxBackups } from '../connections/backups.js'
import { isCredentialRejected } from '../connections/credential-rejections.js'
import { isPlanLimitLatched, spentPlanWindow } from '../connections/plan-limits.js'
import { findConnection } from '../connections/registry.js'
import { isBudgetLatched } from '../runtime/budget-latch.js'
import { defaultModelOf, isUsable, resolveRunModel, type RunModel } from './availability.js'
import type { ModelOverride } from './providers.js'
import type { LoadedAgent } from './types.js'

// A coworker's own chain when it set one (empty included: it wants none), the box's otherwise. The
// Rerun credit stays the box's switch whichever chain is read.
export type OwnBackups = readonly BoxDefaultModel[] | null

async function chainOf(own: OwnBackups): Promise<{ backups: readonly BoxDefaultModel[]; rerunCreditLastResort: boolean }> {
    const box = await readBoxBackups()
    return { backups: own ?? box.backups, rerunCreditLastResort: box.rerunCreditLastResort }
}

export const triedModelKey = (connectionId: string, model: string): string => `${connectionId}:${model}`

// The next model a turn can move to once the subscription it ran on is out, or its model failed: the
// listed backups in their order, then, after a limit only, the Rerun credit when the owner switched it
// on (it is spent once every plan is out, never for a model that failed). After a limit, a backup on a
// connection already tried is skipped whatever its model, since the limit belongs to the subscription.
// After a failed model (`triedModels`), only the pairs already tried are, so another model of the same
// key can take over. A connection at its limit, or whose provider turned its credential away, is
// skipped either way: the turn would only fail on another error.
export async function pickBackup(tried: ReadonlySet<string>, own: OwnBackups, triedModels?: ReadonlySet<string>): Promise<RunModel | null> {
    const { backups, rerunCreditLastResort } = await chainOf(own)
    const wasTried = (connectionId: string, model: string) => (triedModels ? triedModels.has(triedModelKey(connectionId, model)) : tried.has(connectionId))
    for (const backup of backups) {
        if (wasTried(backup.connectionId, backup.model) || isPlanLimitLatched(backup.connectionId, Date.now(), backup.model) || isCredentialRejected(backup.connectionId)) continue
        const connection = await findConnection(backup.connectionId)
        if (connection && isUsable(connection, backup.model)) return { connection, provider: connection.config.provider, model: backup.model }
    }
    if (triedModels || !rerunCreditLastResort || tried.has(RERUN_CONNECTION_ID) || isBudgetLatched()) return null
    const rerun = await findConnection(RERUN_CONNECTION_ID)
    if (!rerun) return null
    const model = defaultModelOf(rerun)
    return isUsable(rerun, model) ? { connection: rerun, provider: rerun.config.provider, model } : null
}

export async function hasBackups(own: OwnBackups): Promise<boolean> {
    const { backups, rerunCreditLastResort } = await chainOf(own)
    return backups.length > 0 || rerunCreditLastResort
}

// What a run is served on: the pair it asked for, or a backup while that pair's subscription is out.
// `askedOut` tells a subscription that came back from one still out with no backup free to take over.
export async function servedRunModel(agent: LoadedAgent, override?: ModelOverride): Promise<{ served: RunModel; asked: RunModel; askedOut: boolean }> {
    const asked = await resolveRunModel(agent, override)
    const connectionId = asked.connection?.id
    if (!connectionId || connectionId === RERUN_CONNECTION_ID || !isPlanLimitLatched(connectionId, Date.now(), asked.model)) return { served: asked, asked, askedOut: false }
    const backup = await pickBackup(new Set([connectionId]), agent.config.backups)
    return { served: backup ?? asked, asked, askedOut: true }
}

function endOf(run: RunModel): ProviderSwitch['from'] {
    return { connectionId: run.connection?.id ?? RERUN_CONNECTION_ID, provider: run.provider, model: run.model, name: run.connection?.config.name ?? run.provider }
}

const samePair = (end: ProviderSwitch['to'], run: RunModel): boolean => end.connectionId === (run.connection?.id ?? RERUN_CONNECTION_ID) && end.model === run.model

// A limit is the reason a line states by saying none, as every line did before there was another.
export type SwitchReason = NonNullable<ProviderSwitch['reason']>

export function switchedTo(from: RunModel, to: RunModel, reason: SwitchReason = 'limit'): ProviderSwitch {
    if (reason === 'error') return { kind: 'switch', from: endOf(from), to: endOf(to), resetsAt: null, reason }
    const resetsAt = from.connection ? (spentPlanWindow(from.connection.id, from.model)?.resetsAt ?? null) : null
    return { kind: 'switch', from: endOf(from), to: endOf(to), resetsAt }
}

// The line a turn opens with, if any. A conversation already on this backup says nothing again; one
// that ran on a backup and is now served by the subscription it left says it is back, unless that
// subscription is still out and only serves the turn because no backup is free. `last` never is a
// move after a model that failed (`lastProviderSwitch`): nothing says such a model is back.
export function switchOpeningTurn(asked: RunModel, served: RunModel, last: ProviderSwitch | null, askedOut: boolean): ProviderSwitch | undefined {
    if (served !== asked) return last?.kind === 'switch' && samePair(last.to, served) ? undefined : switchedTo(asked, served)
    if (askedOut || last?.kind !== 'switch' || last.from.connectionId !== served.connection?.id || samePair(last.to, served)) return undefined
    return { kind: 'back', from: last.to, to: endOf(served), resetsAt: null }
}
