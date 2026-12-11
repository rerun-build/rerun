import 'server-only'
import { actorFromContext, type AccessLevel } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { readModelPins } from '@/app/api/_services/model-pins.service'
import { ApiError } from '@/lib/api-error'
import { getBrand } from '@/lib/brand/server'
import { refusal } from '@/lib/i18n/action-error'
import { getAgent as engineGetAgent, listConnections, patchAgent as enginePatchAgent, supportsModelRoutes } from '@/lib/engine/client'
import { brandConnections, creditGatesModels, creditWindowView, planWindowView, rerunCreditOf } from '@/lib/engine/ai-sources'
import { assertModelOffered, runsOnOrganizationKey, withOrganizationCatalog } from '@/ee/services/organization-workspace-models.service'
import { boxDefaultPick, connectionGroups } from '@/lib/engine/model-groups'
import type { EngineAgentConfigPatch, EngineConnection } from '@/lib/engine/types'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { translatorFor } from '@/lib/i18n/server-translator'
import { RERUN_CONNECTION_ID, routableRoutes, type AgentModels, type ModelChoice, type PinnedModel, type ReasoningEffort, type SetAgentModelInput } from '@rerun/contracts'
import { emitCoworkerChange } from '@/lib/webhooks/hub-events'

// A coworker's model is part of what it is: setting it takes `manage`. On one whose conversations are
// each member's own it stays every member's to set, as the web's picker has it.
const targetOf = (ctx: WorkspaceContext, agentId: string, access: AccessLevel) => resolveRunTarget(agentId, access, actorFromContext(ctx))

const choiceOf = (connectionId: string | null | undefined, model: string | null | undefined): ModelChoice | null => (connectionId && model ? { connectionId, model } : null)

const pinnedOf = (connectionId: string | null | undefined, model: string | null | undefined, effort: ReasoningEffort | null | undefined): PinnedModel | null => {
    const choice = choiceOf(connectionId, model)
    return choice && { ...choice, effort: effort ?? null }
}

// The app's model picker for one coworker: the same groups as the web picker, with what the coworker
// pinned, what it runs today and the models the caller keeps at the top.
export async function readAgentModels(ctx: WorkspaceContext, agentId: string): Promise<AgentModels> {
    const { conn, engineAgentId } = await targetOf(ctx, agentId, 'use')
    const brand = await getBrand()
    const [detail, list, { locale, t }, pinnedToTop] = await Promise.all([
        engineGetAgent(conn, engineAgentId),
        listConnections(conn).then(list => withOrganizationCatalog(list, ctx.workspace.id)),
        recipientLocale(ctx.supabase, ctx.userId, ctx.workspace.id).then(async locale => ({ locale, t: await translatorFor(locale, 'connections', brand.name) })),
        // The pins only order the list: without them the picker still answers.
        readModelPins(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }).catch(() => []),
    ])
    const groups = connectionGroups(brandConnections(list, brand).connections, t, brand.name)
    const credit = rerunCreditOf(ctx.workspace, { modelsOnOrganizationKey: await runsOnOrganizationKey(ctx.workspace) })
    const creditWindow = creditWindowView(credit, t, locale)
    return {
        groups: groups.map(group => ({
            connectionId: group.connectionId,
            label: group.label,
            provider: group.provider,
            defaultModel: group.defaultModel,
            models: group.models.map(model => ({ id: model.id, label: model.label, description: model.description, ...(group.connectionId === RERUN_CONNECTION_ID && credit.none && creditGatesModels(credit) ? { locked: true } : {}) })),
            planWindows: group.connectionId === RERUN_CONNECTION_ID ? (creditWindow ? [creditWindow] : []) : group.planWindows.map(window => planWindowView(window, t, group.provider, locale)),
        })),
        pinned: pinnedOf(detail.config.connectionId, detail.config.model, detail.config.effort),
        resolved: choiceOf(detail.resolvedConnectionId, detail.resolvedModel),
        boxDefault: boxDefaultPick(list.default, groups),
        backups: { own: detail.config.backups !== null, chain: detail.config.backups ?? list.backups.backups, rerunCredit: list.backups.rerunCreditLastResort },
        pinnedToTop,
        // Its own routes when it has them, the workspace's otherwise; the workspace's switch decides.
        smartRouting: { on: detail.config.smartRouting === true, available: list.routes.enabled && routableRoutes(detail.config.routes ?? list.routes.routes).length > 0 },
    }
}

// Smart routing on or off for one coworker. Its model stays: it is the fallback of every conversation
// no route fits. An engine older than Smart routing would drop the field without a word.
export async function setAgentSmartRouting(ctx: WorkspaceContext, agentId: string, on: boolean): Promise<void> {
    const { conn, engineAgentId } = await targetOf(ctx, agentId, 'manage')
    if (on && !(await supportsModelRoutes(conn))) throw new ApiError(400, refusal('smartRoutingNeedsUpdate'))
    await enginePatchAgent(conn, engineAgentId, { smartRouting: on })
    void emitCoworkerChange(agentId, 'coworker.updated', { fields: ['smartRouting'], smartRouting: on })
}

// Same patch as the web picker: a pin names its connection's provider, and following the box clears
// all three fields so no stale connection keeps showing in its usage. The effort goes only when the app
// sends one: a build without the setting leaves it to the engine, and an engine older than the setting
// refuses the field on the Chief of Staff.
export async function setAgentModel(ctx: WorkspaceContext, agentId: string, choice: SetAgentModelInput): Promise<void> {
    const { conn, engineAgentId } = await targetOf(ctx, agentId, 'manage')
    await assertModelOffered(ctx.workspace.id, choice)
    await enginePatchAgent(conn, engineAgentId, choice.model === null ? { connectionId: null, provider: null, model: null } : await modelPinOnMachine(conn, choice))
    void emitCoworkerChange(agentId, 'coworker.updated', { fields: ['model'], model: choice.model })
}

// The config fields that pin a coworker to a model, once the machine is known to hold its connection,
// signed in. A connection removed or signed out since it was picked is refused rather than replaced.
export async function modelPinOnMachine(conn: EngineConnection, choice: PinnedModel): Promise<Pick<EngineAgentConfigPatch, 'connectionId' | 'provider' | 'model' | 'effort'>> {
    const connection = (await listConnections(conn)).connections.find(entry => entry.id === choice.connectionId && entry.connected)
    if (!connection) throw new ApiError(400, refusal('connectionNotOnMachine'))
    return { connectionId: connection.id, provider: connection.provider, model: choice.model, ...(choice.effort !== undefined ? { effort: choice.effort } : {}) }
}
