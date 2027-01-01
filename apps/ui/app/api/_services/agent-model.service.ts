import 'server-only'
import { actorFromContext, type Actor } from '@/app/api/_auth/access'
import { assertRoleHolds } from '@/app/api/_auth/permissions'
import { assertActorFeature } from '@/lib/workspace/features.server'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { resolveRunTarget, type TargetNeed } from '@/app/api/_services/chat.service'
import { coworkerSpaceId } from '@/app/api/_services/coworker-box.service'
import { readModelPins } from '@/app/api/_services/model-pins.service'
import { withCatalogUpdates } from '@/app/api/_services/model-catalog.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { ApiError } from '@/lib/api-error'
import { getBrand } from '@/lib/brand/server'
import { AppError, refusal } from '@/lib/i18n/action-error'
import { getAgent as engineGetAgent, listConnections, patchAgent as enginePatchAgent, supportsModelRoutes } from '@/lib/engine/client'
import { brandConnections, creditGatesModels, creditWindowView, isRerunClosed, planWindowView } from '@/lib/engine/ai-sources'
import { assertModelOffered, withOrganizationCatalog, workspaceCreditOf } from '@/ee/services/organization-workspace-models.service'
import { boxDefaultPick, connectionGroups } from '@/lib/engine/model-groups'
import type { EngineAgentConfigPatch, EngineAgentDetail, EngineConnection } from '@/lib/engine/types'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { translatorFor } from '@/lib/i18n/server-translator'
import { mapWithConcurrency, RERUN_CONNECTION_ID, routableRoutes, routesFor, type AgentModels, type ModelChoice, type PinnedModel, type ReasoningEffort, type SetAgentModelInput } from '@rerun/contracts'
import { emitCoworkerChange } from '@/lib/webhooks/hub-events'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

// A coworker's model is part of what it is: setting it takes `manage`. On one whose conversations are
// each member's own it stays every member's to set, as the web's picker has it.
const targetOf = (ctx: WorkspaceContext, agentId: string, need: TargetNeed) => resolveRunTarget(agentId, need, actorFromContext(ctx))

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
    const [detail, list, { locale, t }, pinnedToTop, spaceId] = await Promise.all([
        engineGetAgent(conn, engineAgentId),
        listConnections(conn).then(list => withOrganizationCatalog(list, ctx.workspace.id)).then(withCatalogUpdates),
        recipientLocale(ctx.supabase, ctx.userId, ctx.workspace.id).then(async locale => ({ locale, t: await translatorFor(locale, 'connections', brand.name) })),
        // The pins only order the list: without them the picker still answers.
        readModelPins(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }).catch(() => []),
        coworkerSpaceId(ctx.workspace.id, engineAgentId),
    ])
    const groups = connectionGroups(brandConnections(list, brand).connections, t, brand.name)
    const credit = await workspaceCreditOf(ctx.workspace)
    const creditWindow = creditWindowView(credit, t, locale)
    return {
        groups: groups.filter(group => !isRerunClosed(group.connectionId, credit)).map(group => ({
            connectionId: group.connectionId,
            label: group.label,
            provider: group.provider,
            defaultModel: group.defaultModel,
            // The app shows a model's description as is: a discovered model says it is new there, on every build.
            models: group.models.map(model => ({ id: model.id, label: model.label, description: model.description ?? (model.isNew ? t('opencode.new') : undefined), ...(group.connectionId === RERUN_CONNECTION_ID && credit.none && creditGatesModels(credit) && !model.onKey ? { locked: true } : {}) })),
            planWindows: group.connectionId === RERUN_CONNECTION_ID ? (creditWindow ? [creditWindow] : []) : group.planWindows.map(window => planWindowView(window, t, group.provider, locale)),
        })),
        pinned: pinnedOf(detail.config.connectionId, detail.config.model, detail.config.effort),
        resolved: choiceOf(detail.resolvedConnectionId, detail.resolvedModel),
        boxDefault: boxDefaultPick(list.default, groups),
        backups: { own: detail.config.backups !== null, chain: detail.config.backups ?? list.backups.backups, rerunCredit: list.backups.rerunCreditLastResort && !credit.closed },
        pinnedToTop,
        // Its own routes when it has them, else its Box's, else the workspace's; the workspace's switch decides.
        smartRouting: { on: detail.config.smartRouting === true, available: list.routes.enabled && routableRoutes(routesFor(detail.config.routes, spaceId, list.spaceRoutes, list.routes.routes)).length > 0 },
    }
}

// Smart routing on or off for one coworker. Its model stays: it is the fallback of every conversation
// no route fits. An engine older than Smart routing would drop the field without a word.
export async function setAgentSmartRouting(ctx: WorkspaceContext, agentId: string, on: boolean): Promise<void> {
    const { conn, engineAgentId } = await targetOf(ctx, agentId, 'coworkers.edit')
    if (on && !(await supportsModelRoutes(conn))) throw new ApiError(400, refusal('smartRoutingNeedsUpdate'))
    await switchSmartRouting(conn, engineAgentId, agentId, on)
}

// Only the field goes: an engine patch that names a model takes the coworker off Smart routing.
async function switchSmartRouting(conn: EngineConnection, engineAgentId: string, agentId: string, on: boolean): Promise<void> {
    await enginePatchAgent(conn, engineAgentId, { smartRouting: on })
    void emitCoworkerChange(agentId, 'coworker.updated', { fields: ['smartRouting'], smartRouting: on })
}

export type SmartRoutingForAll = { switched: number; alreadyOn: number; failed: string[] }

// Every coworker of the workspace on Smart routing at once, each keeping its model as its fallback and
// its own routes. One that fails is named, and the others still go.
export async function enableSmartRoutingForAllCoworkers(actor: Actor, workspaceId: number): Promise<SmartRoutingForAll> {
    await assertActorFeature(actor, 'aiProviders')
    assertRoleHolds(actor, 'ai.routing', 'adminOnlyAiProviders')
    const conn = await getWorkspaceConnection(workspaceId)
    if (!(await supportsModelRoutes(conn))) throw new AppError('smartRoutingNeedsUpdate')
    const { routes } = await listConnections(conn)
    if (!routes.enabled || routableRoutes(routes.routes).length === 0) throw new AppError('smartRoutingNoRoute')
    const { data, error } = await selectMany(createServiceRoleClient(), 'agents', ['id', 'name', 'engine_agent_id'] as const, { workspace_id: workspaceId, kind: 'coworker' })
    if (error) throw new Error(`Failed to read the workspace's coworkers: ${error.message}`)
    const coworkers = (data ?? []).flatMap(({ id, name, engine_agent_id: engineAgentId }) => (engineAgentId ? [{ id, name, engineAgentId }] : []))
    const outcomes = await mapWithConcurrency(coworkers, 4, async ({ id, name, engineAgentId }) => {
        try {
            if ((await engineGetAgent(conn, engineAgentId)).config.smartRouting === true) return { name, outcome: 'alreadyOn' as const }
            await switchSmartRouting(conn, engineAgentId, id, true)
            return { name, outcome: 'switched' as const }
        } catch (err) {
            console.warn('[smart-routing] a coworker stays off Smart routing', id, err instanceof Error ? err.message : err)
            return { name, outcome: 'failed' as const }
        }
    })
    const count = (outcome: string) => outcomes.filter(entry => entry.outcome === outcome).length
    return { switched: count('switched'), alreadyOn: count('alreadyOn'), failed: outcomes.filter(entry => entry.outcome === 'failed').map(entry => entry.name) }
}

// Same patch as the web picker: a pin names its connection's provider, and following the box clears
// all three fields so no stale connection keeps showing in its usage. The effort goes only when the app
// sends one: a build without the setting leaves it to the engine, and an engine older than the setting
// refuses the field on the Chief of Staff.
export async function setAgentModel(ctx: WorkspaceContext, agentId: string, choice: SetAgentModelInput): Promise<void> {
    await setAgentModelAs(actorFromContext(ctx), agentId, choice)
}

// The same change made for whoever the actor is: a member at the picker, or the member a coworker's
// chat turn speaks for when it switches its own model (set_own_model).
export async function setAgentModelAs(actor: Actor, agentId: string, choice: SetAgentModelInput): Promise<EngineAgentDetail> {
    const { conn, engineAgentId } = await resolveRunTarget(agentId, 'coworkers.edit', actor)
    await assertModelOffered(actor.workspaceId, choice)
    const patched = await enginePatchAgent(conn, engineAgentId, choice.model === null ? { connectionId: null, provider: null, model: null } : await modelPinOnMachine(conn, choice))
    void emitCoworkerChange(agentId, 'coworker.updated', { fields: ['model'], model: choice.model })
    return patched
}

// The config fields that pin a coworker to a model, once the machine is known to hold its connection,
// signed in. A connection removed or signed out since it was picked is refused rather than replaced.
export async function modelPinOnMachine(conn: EngineConnection, choice: PinnedModel): Promise<Pick<EngineAgentConfigPatch, 'connectionId' | 'provider' | 'model' | 'effort'>> {
    const connection = (await listConnections(conn)).connections.find(entry => entry.id === choice.connectionId && entry.connected)
    if (!connection) throw new ApiError(400, refusal('connectionNotOnMachine'))
    return { connectionId: connection.id, provider: connection.provider, model: choice.model, ...(choice.effort !== undefined ? { effort: choice.effort } : {}) }
}
