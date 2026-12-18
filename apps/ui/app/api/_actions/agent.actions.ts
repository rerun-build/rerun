'use server'

import { z } from 'zod'
import { assertModelOffered } from '@/ee/services/organization-workspace-models.service'

import { AccessDeniedError, actorFromContext, assertRunInReach, assertSessionInWorkspace, requireLightSessionActor, runSessionsInReach } from '@/app/api/_auth/access'
import { assertPermissionOnAgent, requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { activateAgent, deactivateAgent } from '@/app/api/_services/agent-activation.service'
import { auditByOfCaller, recordAudit } from '@/app/api/_services/audit.service'
import { resolveAgentTarget, resolveRunTarget, sessionRowOf } from '@/app/api/_services/chat.service'
import { NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { deleteAgent, duplicateAgent, moveAgentToBox, readBoardAgents, renameAgent, setAgentLook } from '@/app/api/_services/agent.service'
import type { IsoAgent } from '@/lib/board/types'
import { emitCoworkerChange } from '@/lib/webhooks/hub-events'
import {
    clearMemories as engineClearMemories,
    createMemory as engineCreateMemory,
    cancelRun as engineCancelRun,
    cancelSubRun as engineCancelSubRun,
    deleteMemory as engineDeleteMemory,
    getAgent as engineGetAgent,
    getAgentKeys as engineGetAgentKeys,
    getRun as engineGetRun,
    getRunSteps as engineGetRunSteps,
    getRunTools as engineGetRunTools,
    getAgentUsage as engineGetAgentUsage,
    getAgentStats as engineGetAgentStats,
    getSessionMessages as engineGetSessionMessages,
    listAgentTools as engineListAgentTools,
    agentDataBase,
    type ReadDbTableRowsParams,
    listDbTables as engineListDbTables,
    readDbTableRows as engineReadDbTableRows,
    deleteDbTableRows as engineDeleteDbTableRows,
    dropDbTable as engineDropDbTable,
    purgeDbTable as enginePurgeDbTable,
    listMemories as engineListMemories,
    listRuns as engineListRuns,
    patchAgent as enginePatchAgent,
    activateAgentAutomations as engineActivateAgentAutomations,
    patchMcpServers as enginePatchMcpServers,
    recallMemories as engineRecallMemories,
    updateAgentKeys as engineUpdateAgentKeys,
} from '@/lib/engine/client'
import type { TableListResult } from '@/lib/data/source'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { findPendingHitl, pendingSecrets, pendingSecretVault } from '@/lib/chat-hitl'
import { saveSecretsToVault } from '@/app/api/_services/vault-install.service'
import type { Actor } from '@/app/api/_auth/access'
import type { EngineConnection, EngineAgentConfigPatch, EngineAgentDetail, EngineMcpServer, EngineDbRows, EngineMemory, EngineRun, EngineRunDetail, EngineRunStep, EngineToolCall, EngineToolFamily, EngineUsageBucket, EngineStatsPoint } from '@/lib/engine/types'
import type { CoworkerLook, ModelRoute, ReasoningEffort, StatsQuery, UsageTimeRange } from '@rerun/contracts'
import { agentKindPolicy, coworkerLookSchema, FOREMAN_AGENT_ID, MAX_MEMORY_CHARS, statsQuerySchema } from '@rerun/contracts'
import { engineSessionOf } from '@/lib/foreman/conversation'
import { connectorMcpServerNames, readRegistry } from '@/lib/services/registry'
import { agentVariableUsage, type AgentVariableItem } from '@/lib/services/agent-variables'
import { failureOf, refusal, refusalOf, type ActionFailure, type ActionRefusal, type ErrorCode, type SuccessResult } from '@/lib/i18n/action-error'
import { AGENT_MODEL_FIELDS, agentConfigNeeds } from '@/lib/workspace/feature-tools'
import { requireContextWith, requireCoworkerConfigContext, requireFeatureContext } from '@/lib/workspace/features.server'

export async function deleteAgentAction(id: string) {
    await requireFeatureContext('createCoworkers')
    await assertPermissionOnAgent(id, 'coworkers.delete')
    return deleteAgent(id)
}

const duplicateInputSchema = z.object({
    agentId: z.string().uuid(),
    spaceId: z.string().uuid(),
    position: z.object({ col: z.number().int(), row: z.number().int() }).optional(),
})

export type DuplicateAgentResult = { ok: true; agentId: string; agents: IsoAgent[]; agentName: string; inactive: boolean; schedules: string[]; triggers: string[] } | ActionFailure

// Both ends are checked against the session rather than trusted, by duplicateAgent itself: the
// source has to be reachable, and the Box the copy lands in managed. Any Box of the workspace is a
// valid destination: they all run on the same engine, where the copy never leaves the machine.
export async function duplicateAgentAction(input: unknown): Promise<DuplicateAgentResult> {
    try {
        await requireFeatureContext('createCoworkers')
        const { agentId, spaceId, position } = duplicateInputSchema.parse(input)
        const actor = await requireLightSessionActor()
        const { agent, schedules, triggers } = await duplicateAgent({ actor, agentRowId: agentId, workspaceId: actor.workspaceId, spaceId, position })
        return { ok: true, agentId: agent.id, agents: await readBoardAgents([agent.id]), agentName: agent.name, inactive: Boolean(agent.disabled_at), schedules, triggers }
    } catch (err) {
        return failureOf(err, 'duplicateCoworkerFailed')
    }
}

const moveInputSchema = z.object({ agentId: z.string().uuid(), spaceId: z.string().uuid(), sidebarOrder: z.number().finite().optional() })

export type MoveAgentResult = { ok: true; position: { col: number; row: number } } | ActionFailure

// Both ends are checked by moveAgentToBox: `manage` on the Box it leaves and on the one it joins.
// Nothing moves on the engine, only the rectangle the agent is drawn in.
export async function moveAgentAction(input: unknown): Promise<MoveAgentResult> {
    try {
        const { agentId, spaceId, sidebarOrder } = moveInputSchema.parse(input)
        return await moveAgentToBox(agentId, spaceId, await requireLightSessionActor(), sidebarOrder)
    } catch (err) {
        return failureOf(err, 'moveCoworkerFailed')
    }
}

// Ownership goes through assertAgentInWorkspace rather than the usual chat target: that one throws
// on a disabled agent, which is precisely the agent this acts on.
export async function activateAgentAction(agentId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        await assertPermissionOnAgent(agentId, 'coworkers.edit')
        await activateAgent(agentId)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'activateCoworkerFailed')
    }
}

// The same ownership path as activateAgentAction: an agent already off is still the caller's to manage.
export async function deactivateAgentAction(agentId: string): Promise<{ ok: true } | ActionFailure> {
    try {
        await assertPermissionOnAgent(agentId, 'coworkers.edit')
        await deactivateAgent(agentId)
        return { ok: true }
    } catch (err) {
        return failureOf(err, 'deactivateCoworkerFailed')
    }
}

export async function renameAgentAction(agentId: string, newName: string): Promise<{ name: string; handle: string | null }> {
    await assertPermissionOnAgent(agentId, 'coworkers.edit')
    return renameAgent(agentId, newName)
}

export async function setAgentLookAction(agentId: string, look: CoworkerLook | null): Promise<void> {
    await assertPermissionOnAgent(agentId, 'coworkers.edit')
    await setAgentLook(agentId, coworkerLookSchema.nullable().parse(look))
}

// --- Agent config (Settings tab) ---

export async function getAgentDetailAction(agentId: string): Promise<EngineAgentDetail | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineGetAgent(conn, engineAgentId)
    } catch {
        return null
    }
}

export async function listAgentToolsAction(agentId: string): Promise<EngineToolFamily[]> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineListAgentTools(conn, engineAgentId)
    } catch {
        return []
    }
}

// Skipping the install is still the end of it, so the agent's schedules and webhooks are switched
// on as if it had closed the setup itself. Silent on failure, like the setup read above: an
// unreachable box, or an engine too old to know the route, must not turn a skip into an error.
export async function activateAgentAutomationsAction(agentId: string): Promise<void> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineActivateAgentAutomations(conn, engineAgentId)
    } catch {}
}

// The model a coworker runs on, its effort included: what the model picker sets. On a coworker whose
// conversations are each member's own, any member picks it; everything else takes `manage`.
export async function updateAgentConfigAction(agentId: string, patch: EngineAgentConfigPatch & { soul?: string; install?: string }): Promise<SuccessResult> {
    try {
        await requireContextWith(agentConfigNeeds(patch))
        const onlyTheModel = Object.keys(patch).every(field => AGENT_MODEL_FIELDS.has(field))
        const { conn, engineAgentId } = onlyTheModel ? await resolveRunTarget(agentId, 'coworkers.edit') : await resolveAgentTarget(agentId, 'coworkers.edit')
        await assertModelOffered(conn.workspaceId, patch)
        await enginePatchAgent(conn, engineAgentId, patch)
        void emitCoworkerChange(agentId, 'coworker.updated', { fields: Object.keys(patch) })
        if (patch.soul !== undefined && conn.workspaceId) void recordAudit(conn.workspaceId, auditByOfCaller(undefined), { action: 'soulChanged', about: { engineAgentId } })
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
}

// What the Chief of Staff may spend without asking changes what it is, like a coworker's: it takes
// `manage`, a workspace admin, where its other settings take any member (resolveRunTarget).
export async function allowForemanPaidDataAction(): Promise<SuccessResult> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(FOREMAN_AGENT_ID, 'chiefOfStaff.configure')
        await enginePatchAgent(conn, engineAgentId, { paidDataAlwaysAllow: true })
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
}

// A connector owns its MCP servers: install and uninstall write them through the compiler, which
// calls the engine directly. Editing one from the panel would leave the registry describing a
// footprint that no longer exists, so this path refuses to touch them.
export async function patchAgentMcpServersAction(agentId: string, body: { upsert?: EngineMcpServer[]; remove?: string[] }): Promise<SuccessResult & { detail?: EngineAgentDetail }> {
    try {
        await requireFeatureContext('connectApps')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'apps.connect')
        const owned = connectorMcpServerNames(await readRegistry(conn, engineAgentId))
        const touched = [...(body.upsert ?? []).map(s => s.name), ...(body.remove ?? [])]
        const claimed = touched.find(name => owned.has(name))
        if (claimed) return { success: false, ...refusal('mcpServerOwnedByApp', { name: claimed }) }
        const detail = await enginePatchMcpServers(conn, engineAgentId, body)
        return { success: true, detail }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateMcpServersFailed') }
    }
}

export async function getAgentKeysAction(agentId: string): Promise<{ keys: string[]; engineKeys: string[] }> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        return await engineGetAgentKeys(conn, engineAgentId)
    } catch {
        return { keys: [], engineKeys: [] }
    }
}

// The keys of a coworker's .env for its Settings tab, names only, with what reads each one. Any member
// who sees its config sees the list; replacing or deleting one still goes through updateAgentKeysAction.
// Null when the engine cannot be reached, which the tab tells apart from an empty list.
export async function listAgentVariablesAction(agentId: string): Promise<AgentVariableItem[] | null> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [{ keys }, detail, registry] = await Promise.all([engineGetAgentKeys(conn, engineAgentId), engineGetAgent(conn, engineAgentId), readRegistry(conn, engineAgentId)])
        return agentVariableUsage(keys, detail.config.mcpServers, registry)
    } catch {
        return null
    }
}

// `connectionId` / `model` are the pin the agent carries, null when it picked nothing and follows
// the Box default. `resolved*` is what the engine would actually run it on, which is the pin when
// there is one and the Box default otherwise. `loaded` keeps "the fetch failed" apart from
// "this agent chose nothing": both leave the pin null and they are not the same state. `effort` goes
// with the pinned model, null on the provider's default.
// `smartRouting`: a route picked per conversation, `model` then being its fallback; `ownRoutes`: its
// own routes, null when it follows the workspace's.
export type ModelSelectorContext = { connectionId: string | null; model: string | null; effort: ReasoningEffort | null; resolvedConnectionId: string | null; resolvedModel: string | null; smartRouting: boolean; ownRoutes: ModelRoute[] | null; loaded: boolean }

// The guided-setup state the chat needs before it can decide between the composer and the
// install button. An engine that cannot be reached, or one too old to know about INSTALL.md,
// answers null: no gate rather than a chat nobody can type in. `sessionId` is the conversation the
// install was started in, as the row the agent panel opens.
export type AgentSetupInfo = { required: boolean | null; completedAt: string | null; prompt: string; sessionId: string | null }

// What a conversation needs about the agent itself, from the one read of it both the in-chat
// ModelSelector and the setup gate draw on. The connections are a machine-level fetch (see
// listBoxConnectionsAction) shared by every agent of the workspace. The foreman has no setup.
export type AgentContext = { model: ModelSelectorContext; setup: AgentSetupInfo | null }

export async function getAgentContextAction(agentId: string): Promise<AgentContext> {
    try {
        const { conn, engineAgentId } = await resolveRunTarget(agentId)
        const detail = await engineGetAgent(conn, engineAgentId)
        const installSession = detail.config.setup.sessionId
        return {
            model: {
                connectionId: detail.config.connectionId ?? null,
                model: detail.config.model ?? null,
                effort: detail.config.effort ?? null,
                resolvedConnectionId: detail.resolvedConnectionId ?? null,
                resolvedModel: detail.resolvedModel ?? null,
                smartRouting: detail.config.smartRouting === true,
                ownRoutes: detail.config.routes ?? null,
                loaded: true,
            },
            setup:
                agentId === FOREMAN_AGENT_ID
                    ? null
                    : {
                          required: detail.config.setup.required,
                          completedAt: detail.config.setup.completedAt,
                          prompt: detail.install,
                          sessionId: installSession ? await sessionRowOf(agentId, installSession) : null,
                      },
        }
    } catch {
        return { model: { connectionId: null, model: null, effort: null, resolvedConnectionId: null, resolvedModel: null, smartRouting: false, ownRoutes: null, loaded: false }, setup: null }
    }
}

export async function updateAgentKeysAction(agentId: string, body: { set?: Record<string, string>; remove?: string[] }): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineUpdateAgentKeys(conn, engineAgentId, body)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerVariablesFailed') }
    }
}

// A coworker asking for a credential in the chat is answered by whoever may answer its cards, so this
// path takes `conversations.answer` only. What makes that safe is that it writes nothing but the keys the pending request
// of that conversation names, read back from the engine rather than from the caller. Any other key
// goes through updateAgentKeysAction, which takes `manage`.
export async function answerSecretRequestAction(sessionId: string, values: Record<string, string>): Promise<SuccessResult> {
    try {
        const session = await assertSessionInWorkspace(sessionId)
        await writeRequestedSecrets(await resolveAgentTarget(session.agent_id, 'conversations.answer'), session.engine_session_id, values)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'saveCredentialsFailed') }
    }
}

// The same answer in a conversation with the Chief of Staff, one of the caller's own threads. Its form
// may send the values to the Vault, with the caller's rights: the answer then names the entry.
export async function answerForemanSecretRequestAction(conversationId: string, values: Record<string, string>): Promise<SuccessResult & { vaultEntry?: { id: string; name: string } }> {
    try {
        const ctx = await requireWorkspaceContext()
        const conversation = await engineSessionOf(ctx, conversationId)
        if (!conversation) throw new AccessDeniedError('secretNotRequested')
        const vaultEntry = await writeRequestedSecrets(await resolveAgentTarget(FOREMAN_AGENT_ID), conversation.engineSessionId, values, actorFromContext(ctx))
        return { success: true, ...(vaultEntry ? { vaultEntry } : {}) }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'saveCredentialsFailed') }
    }
}

// Where the values go is read off the pending request on the engine, never from the caller: only the
// Chief of Staff's form can name the Vault, and only the person typing them gives it their rights.
async function writeRequestedSecrets({ conn, engineAgentId }: Awaited<ReturnType<typeof resolveAgentTarget>>, engineSessionId: string | null, values: Record<string, string>, vaultActor?: Actor): Promise<{ id: string; name: string } | null> {
    const messages = engineSessionId ? transformEngineMessages(await engineGetSessionMessages(conn, engineAgentId, engineSessionId)) : []
    const pending = findPendingHitl(messages)
    const requested = new Set(pending?.kind === 'secret' ? pendingSecrets(pending.input).map(secret => secret.key) : [])
    const keys = Object.keys(values)
    if (keys.length === 0 || keys.some(key => !requested.has(key))) throw new AccessDeniedError('secretNotRequested')
    const vault = pending?.kind === 'secret' ? pendingSecretVault(pending.input) : null
    if (!vault) {
        await engineUpdateAgentKeys(conn, engineAgentId, { set: values })
        return null
    }
    if (engineAgentId !== FOREMAN_AGENT_ID || !vaultActor) throw new AccessDeniedError('secretNotRequested')
    const item = await saveSecretsToVault(vault, values, vaultActor)
    return { id: item.id, name: item.name }
}

// --- Data tab (agent's private SQLite database, read-only) ---

// Resolving the coworker fails with messages written for the user (inactive, not found); the engine
// call fails with transport details that are not.
export async function listAgentTablesAction(agentId: string): Promise<TableListResult> {
    let target: Awaited<ReturnType<typeof resolveAgentTarget>>
    try {
        target = await resolveAgentTarget(agentId)
    } catch (err) {
        if (err instanceof NoEngineError) return { success: true, tables: [] }
        return { success: false, ...(err instanceof Error && err.message ? refusalOf(err) : refusal('agentDbUnreachable')) }
    }
    try {
        return { success: true, tables: await engineListDbTables(target.conn, agentDataBase(target.engineAgentId)) }
    } catch {
        return { success: false, ...refusal('agentDbUnreachable') }
    }
}

export async function readAgentTableRowsAction(agentId: string, table: string, params: ReadDbTableRowsParams): Promise<EngineDbRows | null> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineReadDbTableRows(conn, agentDataBase(engineAgentId), table, params)
    } catch {
        return null
    }
}

export async function deleteAgentTableRowsAction(agentId: string, table: string, rowids: (number | string)[]): Promise<SuccessResult & { deleted?: number }> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const { deleted } = await engineDeleteDbTableRows(conn, agentDataBase(engineAgentId), table, rowids)
        return { success: true, deleted }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteRowsFailed') }
    }
}

export async function dropAgentTableAction(agentId: string, table: string): Promise<SuccessResult> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineDropDbTable(conn, agentDataBase(engineAgentId), table)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteTableFailed') }
    }
}

// An engine that predates the purge route answers a bare 404, which reads as a broken agent
// unless we name it: the agent is fine, the machine it runs on is just behind.
function describeDataError(err: unknown, fallback: ErrorCode): ActionRefusal {
    const message = err instanceof Error ? err.message : ''
    if (/failed: 404\b/.test(message)) return refusal('purgeNeedsEngineUpdate')
    return message ? refusalOf(err) : refusal(fallback)
}

export async function purgeAgentTableAction(agentId: string, table: string): Promise<SuccessResult & { deleted?: number }> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const { deleted } = await enginePurgeDbTable(conn, agentDataBase(engineAgentId), table)
        return { success: true, deleted }
    } catch (err) {
        return { success: false, ...describeDataError(err, 'purgeTableFailed') }
    }
}

// Everything the Monitoring tab draws, behind one resolution of the agent: the tab polls, and as
// separate actions its charts used to queue one after the other on every tick.
export async function readAgentMonitoringAction(agentId: string, usageRange: UsageTimeRange, queries: StatsQuery[]): Promise<{ usage: EngineUsageBucket[] | null; stats: (EngineStatsPoint[] | null)[] }> {
    try {
        await requirePermission('workspace.usage')
        const parsed = queries.map(query => statsQuerySchema.parse(query))
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [usage, stats] = await Promise.all([
            engineGetAgentUsage(conn, engineAgentId, usageRange).catch(() => null),
            Promise.all(parsed.map(query => engineGetAgentStats(conn, engineAgentId, query).catch(() => null))),
        ])
        return { usage, stats }
    } catch {
        return { usage: null, stats: queries.map(() => null) }
    }
}

// --- Memories tab ---

export async function listMemoriesAction(agentId: string): Promise<EngineMemory[]> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineListMemories(conn, engineAgentId)
    } catch {
        return []
    }
}

export async function createMemoryAction(agentId: string, params: { content: string; kind?: string; tags?: string[] }): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        if (params.content.trim().length > MAX_MEMORY_CHARS) return { success: false, ...refusal('memoryTooLong', { max: MAX_MEMORY_CHARS }) }
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineCreateMemory(conn, engineAgentId, params)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createMemoryFailed') }
    }
}

export async function recallMemoriesAction(agentId: string, query: string, limit = 5): Promise<EngineMemory[]> {
    try {
        await requireCoworkerConfigContext('view')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineRecallMemories(conn, engineAgentId, { query, limit })
    } catch {
        return []
    }
}

export async function deleteMemoryAction(agentId: string, memoryId: string): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineDeleteMemory(conn, engineAgentId, memoryId)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteMemoryFailed') }
    }
}

export async function clearMemoriesAction(agentId: string): Promise<SuccessResult> {
    try {
        await requireCoworkerConfigContext('edit')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineClearMemories(conn, engineAgentId)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'clearMemoriesFailed') }
    }
}

// --- Runs (execution history) ---
// Every fire (chat / one-off / scheduled / triggered) is audited in the engine's
// `runs` table. The list is agent-wide; listScheduleRunsAction and
// listTriggerRunsAction (agent-routines.actions.ts) narrow it to one routine by
// matching the engine sessions titled `schedule: <slug>` / `trigger: <slug>`.

async function assertRunReachable(agentId: string, conn: EngineConnection, engineAgentId: string, runId: string): Promise<void> {
    const reach = await runSessionsInReach(agentId, [])
    if (agentKindPolicy(reach.agent.kind).conversations !== 'per-member') return
    const run = await engineGetRun(conn, engineAgentId, runId)
    assertRunInReach(await runSessionsInReach(agentId, [run.sessionId], reach.actor), run)
}

export async function listRunsAction(agentId: string, limit?: number): Promise<EngineRun[]> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const runs = await engineListRuns(conn, engineAgentId, { limit })
        const reach = await runSessionsInReach(agentId, runs.map(run => run.sessionId))
        return runs.filter(run => reach.inReach(run.sessionId))
    } catch {
        return []
    }
}

export async function getRunAction(agentId: string, runId: string): Promise<EngineRunDetail | null> {
    try {
        const { conn, engineAgentId } = await resolveRunTarget(agentId)
        const run = await engineGetRun(conn, engineAgentId, runId)
        assertRunInReach(await runSessionsInReach(agentId, [run.sessionId]), run)
        return run
    } catch {
        return null
    }
}

export async function getRunStepsAction(agentId: string, runId: string): Promise<EngineRunStep[]> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        await assertRunReachable(agentId, conn, engineAgentId, runId)
        return await engineGetRunSteps(conn, engineAgentId, runId)
    } catch {
        return []
    }
}

export async function getRunToolsAction(agentId: string, runId: string): Promise<EngineToolCall[]> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        await assertRunReachable(agentId, conn, engineAgentId, runId)
        return await engineGetRunTools(conn, engineAgentId, runId)
    } catch {
        return []
    }
}

// Returns whether the engine took the cancellation. `abortRun` frees the session claim before it
// answers, so awaiting this is what tells a caller it may start the next run on that conversation.
export async function cancelRunAction(agentId: string, runId: string): Promise<boolean> {
    try {
        const { conn, engineAgentId } = await resolveRunTarget(agentId)
        await assertRunReachable(agentId, conn, engineAgentId, runId)
        await engineCancelRun(conn, engineAgentId, runId)
        return true
    } catch {
        return false
    }
}

export async function cancelSubRunAction(agentId: string, runId: string, taskId: string): Promise<boolean> {
    try {
        const { conn, engineAgentId } = await resolveRunTarget(agentId)
        await assertRunReachable(agentId, conn, engineAgentId, runId)
        await engineCancelSubRun(conn, engineAgentId, runId, taskId)
        return true
    } catch {
        return false
    }
}
