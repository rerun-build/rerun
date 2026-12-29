'use server'

import { actorFromContext } from '@/app/api/_auth/access'
import { requireWorkspaceContext, requireWorkspaceId, type WorkspaceContext } from '@/app/api/_auth/ownership'
import { assertRoleHolds, requirePermission } from '@/app/api/_auth/permissions'
import { enableSmartRoutingForAllCoworkers, type SmartRoutingForAll } from '@/app/api/_services/agent-model.service'
import {
    claudeKeysFromCode,
    codexKeysWhenApproved,
    createAiConnection,
    deleteAiConnection,
    getAiConnectionUsage,
    listAiConnectionsWithOffers,
    probeCustomEndpoint,
    setWorkspaceBackupModels,
    setWorkspaceDefaultModel,
    startClaudeSignIn,
    startCodexSignIn,
    updateAiConnection,
    updateAiConnectionKeys,
    type AiConnectionsList,
} from '@/app/api/_services/ai-connection.service'
import { grokKeysWhenApproved, startGrokSignIn, storeGrokSignIn } from '@/app/api/_services/grok-sign-in.service'
import { setSpaceRoutes, setWorkspaceRoutes } from '@/app/api/_services/model-routes.service'
import { cancelAntigravitySignIn, finishAntigravitySignIn, openedAntigravitySignIn, startAntigravitySignIn } from '@/app/api/_services/antigravity-sign-in.service'
import { NoPlanError } from '@/app/api/_services/capacity.service'
import { cancelKimiSignIn, openedKimiSignIn, pollKimiSignIn, startKimiSignIn } from '@/app/api/_services/kimi-sign-in.service'
import { readModelPins, setModelPin } from '@/app/api/_services/model-pins.service'
import type { ClaudeOAuthStart } from '@/lib/engine/claude-oauth'
import type { CodexDeviceAuthStart } from '@/lib/engine/codex-oauth'
import { mintAntigravitySignIn, mintGrokSignIn, mintKimiSignIn, openAntigravitySignIn, openGrokSignIn, openKimiSignIn } from '@/lib/engine/sign-in-ticket'
import type { BoxBackupModels, BoxConnection, BoxConnectionUsage, BoxDefault, CreateBoxConnectionInput, UpdateBoxConnectionInput } from '@/lib/engine/types'
import { NO_BOX_BACKUPS, NO_BOX_ROUTES, NO_SPACE_ROUTES, antigravitySignInFinishInputSchema, boxRoutesSchema, spaceRoutesWriteSchema, type ModelRoute, type AntigravitySignInFinishInput, type AntigravitySignInStart, customProbeInputSchema, grokSignInPollInputSchema, modelPinInputSchema, type BoxRoutes, type CustomProbeInput, type ModelChoice, type ModelPinInput, type CustomProbeResult, type GrokSignInPoll, type GrokSignInPollInput, type GrokSignInStart, kimiSignInPollInputSchema, type KimiSignInPoll, type KimiSignInPollInput, type KimiSignInStart } from '@rerun/contracts'
import { failureOf, refusal, refusalOf, type ActionFailure, type ActionRefusal, type ErrorCode } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'

// The AI providers of the workspace, for the web dialog. The workspace of the session is the whole
// scope, so these actions take no id at all; the logic is shared with the app in ai-connection.service.
//
// Server Actions cannot surface a thrown message in production (Next redacts it to a digest), so
// the mutations answer with a serializable result instead of throwing. A workspace with no engine
// yet reads as empty rather than as an error.

type Refusal = { success: false } & ActionRefusal
type Result = { success: true } | Refusal

function requireProviders(): Promise<WorkspaceContext> {
    return requirePermission('ai.providers', 'adminOnlyAiProviders')
}

async function requireProvidersWorkspaceId(): Promise<number> {
    return (await requireProviders()).workspace.id
}

// Routes, backups and Smart routing for all are `ai.routing`, under the switch that capped them before roles.
async function requireRouting(): Promise<WorkspaceContext> {
    const ctx = await requireFeatureContext('aiProviders')
    assertRoleHolds(actorFromContext(ctx), 'ai.routing', 'adminOnlyAiProviders')
    return ctx
}

function refused(err: unknown, fallback: ErrorCode): Refusal {
    return { success: false, ...refusalOf(err, fallback) }
}

// A workspace an organization runs is told it is paused: it has no trial to start.
function refusedNoPlan(err: NoPlanError, offer: ErrorCode): Refusal & { reason: 'no_plan' } {
    return { success: false, ...refusal(err.code === 'managedWorkspacePaused' ? err.code : offer), reason: 'no_plan' }
}

// `no_plan` lets the caller offer the trial instead of a dead end: without a plan there is no machine
// to hold a credential, whatever the user pastes.
type CreateResult = { success: true; connection: BoxConnection } | (Refusal & { reason?: 'no_plan' })

// Never the fresh read: an action holds every later action of the tab while it waits, and the plan
// usage reads can take seconds. The AI providers panel asks GET /api/ai-connections for it instead.
export async function listAiConnectionsAction(): Promise<AiConnectionsList> {
    try {
        return await listAiConnectionsWithOffers(await requireWorkspaceId())
    } catch {
        return { connections: [], default: null, backups: NO_BOX_BACKUPS, routes: NO_BOX_ROUTES, spaceRoutes: NO_SPACE_ROUTES, opencodeOffered: false, customOffered: false, grokOffered: false, antigravityOffered: false, kimiOffered: false, azureOffered: false, azureSignInOffered: false, microsoftOffered: false, routingOffered: false, boxRoutingOffered: false }
    }
}

// The same list for a store that already holds one: null when the hub or the engine did not answer,
// so the caller keeps what it has instead of taking the empty list for the workspace's.
export async function refreshAiConnectionsAction(): Promise<AiConnectionsList | null> {
    try {
        return await listAiConnectionsWithOffers(await requireWorkspaceId())
    } catch {
        return null
    }
}

export async function probeCustomEndpointAction(input: CustomProbeInput): Promise<{ success: true; result: CustomProbeResult } | (Refusal & { reason?: 'no_plan' })> {
    try {
        await requireFeatureContext('aiProviders')
        return { success: true, result: await probeCustomEndpoint(await requireWorkspaceId(), customProbeInputSchema.parse(input)) }
    } catch (err) {
        if (err instanceof NoPlanError) return refusedNoPlan(err, 'trialToConnectModel')
        return refused(err, 'endpointUnreachable')
    }
}

export async function setDefaultModelAction(pick: BoxDefault | null): Promise<Result> {
    try {
        const ctx = await requirePermission('ai.routing', 'adminOnlyAiProviders')
        await setWorkspaceDefaultModel(ctx.workspace.id, pick)
        return { success: true }
    } catch (err) {
        return refused(err, 'setDefaultModelFailed')
    }
}

// The models the person signed in keeps at the top of every picker of this workspace.
export async function loadModelPinsAction(): Promise<ModelChoice[] | null> {
    try {
        const ctx = await requireWorkspaceContext()
        return await readModelPins(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId })
    } catch {
        return null
    }
}

// Anyone pins for themselves, even on a coworker whose model they may not change.
export async function toggleModelPinAction(input: ModelPinInput): Promise<{ success: true; pins: ModelChoice[] } | Refusal> {
    const parsed = modelPinInputSchema.safeParse(input)
    if (!parsed.success) return { success: false, ...refusal('setModelPinFailed') }
    try {
        const ctx = await requireWorkspaceContext()
        return { success: true, pins: await setModelPin(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }, parsed.data) }
    } catch (err) {
        return refused(err, 'setModelPinFailed')
    }
}

export async function setRoutesAction(input: BoxRoutes): Promise<Result> {
    const parsed = boxRoutesSchema.safeParse(input)
    if (!parsed.success) return { success: false, ...refusal('setRoutesFailed') }
    try {
        await setWorkspaceRoutes((await requireRouting()).workspace.id, parsed.data)
        return { success: true }
    } catch (err) {
        return refused(err, 'setRoutesFailed')
    }
}

// The routes of one Box, null to send it back to the workspace's: whoever may change the workspace's.
export async function setSpaceRoutesAction(spaceId: string, routes: ModelRoute[] | null): Promise<Result> {
    const parsed = spaceRoutesWriteSchema.safeParse({ routes })
    if (!parsed.success || !spaceId) return { success: false, ...refusal('setRoutesFailed') }
    try {
        await setSpaceRoutes((await requireRouting()).workspace.id, spaceId, parsed.data.routes)
        return { success: true }
    } catch (err) {
        return refused(err, 'setRoutesFailed')
    }
}

export async function enableSmartRoutingForAllAction(): Promise<({ success: true } & SmartRoutingForAll) | Refusal> {
    try {
        const ctx = await requireRouting()
        return { success: true, ...(await enableSmartRoutingForAllCoworkers(actorFromContext(ctx), ctx.workspace.id)) }
    } catch (err) {
        return refused(err, 'smartRoutingForAllFailed')
    }
}

export async function setBackupModelsAction(next: BoxBackupModels): Promise<Result> {
    try {
        await setWorkspaceBackupModels((await requireRouting()).workspace.id, next)
        return { success: true }
    } catch (err) {
        return refused(err, 'setBackupModelsFailed')
    }
}

export async function createAiConnectionAction(params: CreateBoxConnectionInput): Promise<CreateResult> {
    try {
        return { success: true, connection: await createAiConnection(await requireProvidersWorkspaceId(), params) }
    } catch (err) {
        if (err instanceof NoPlanError) return refusedNoPlan(err, 'trialToConnectClaude')
        return refused(err, 'createConnectionFailed')
    }
}

export async function updateAiConnectionAction(id: string, patch: UpdateBoxConnectionInput): Promise<{ success: true; connection: BoxConnection } | Refusal> {
    try {
        return { success: true, connection: await updateAiConnection(await requireProvidersWorkspaceId(), id, patch) }
    } catch (err) {
        return refused(err, 'updateConnectionFailed')
    }
}

export async function updateAiConnectionKeysAction(id: string, body: { set?: Record<string, string>; remove?: string[] }): Promise<Result> {
    try {
        await updateAiConnectionKeys(await requireProvidersWorkspaceId(), id, body)
        return { success: true }
    } catch (err) {
        return refused(err, 'saveCredentialFailed')
    }
}

export async function getAiConnectionUsageAction(id: string): Promise<BoxConnectionUsage> {
    try {
        await requireFeatureContext('aiProviders')
        return await getAiConnectionUsage(await requireWorkspaceId(), id)
    } catch {
        return { agents: [], automations: [], isBoxDefault: false }
    }
}

export async function deleteAiConnectionAction(id: string): Promise<{ success: true; released: BoxConnectionUsage } | Refusal> {
    try {
        return { success: true, released: await deleteAiConnection(await requireProvidersWorkspaceId(), id) }
    } catch (err) {
        return refused(err, 'deleteConnectionFailed')
    }
}

// The exchange returns the keys rather than persisting them: the caller either creates a
// connection with them or patches an existing one, and only it knows which. The keys reach the
// browser, so only a role that manages the AI providers starts or finishes a sign-in.

export async function startClaudeOAuthAction(): Promise<ClaudeOAuthStart> {
    await requireProviders()
    return startClaudeSignIn()
}

export async function exchangeClaudeSubscriptionAction(code: string, verifier: string, state: string): Promise<{ success: true; keys: Record<string, string> } | Refusal> {
    try {
        await requireProviders()
        return { success: true, keys: await claudeKeysFromCode(code, verifier, state) }
    } catch (err) {
        return refused(err, 'tokenExchangeFailed')
    }
}

export async function startCodexDeviceAuthAction(): Promise<({ ok: true } & CodexDeviceAuthStart) | ActionFailure> {
    try {
        await requireProviders()
        return { ok: true, ...(await startCodexSignIn()) }
    } catch (err) {
        return failureOf(err, 'couldNotStartConnection')
    }
}

export async function pollCodexDeviceAuthAction(deviceAuthId: string, userCode: string): Promise<{ status: 'pending' } | { status: 'ok'; keys: Record<string, string> } | ({ status: 'error' } & ActionRefusal)> {
    try {
        await requireProviders()
        const keys = await codexKeysWhenApproved(deviceAuthId, userCode)
        return keys ? { status: 'ok', keys } : { status: 'pending' }
    } catch (err) {
        return { status: 'error', ...refusalOf(err, 'deviceAuthFailed') }
    }
}

// The Grok sign-in runs on the same sealed ticket as the app's, and the hub stores the connection the
// moment it is approved: unlike the two above, no key ever comes back to the browser. Held to the AI
// providers permission, as every other change to them.
export async function startGrokSignInAction(): Promise<({ ok: true } & GrokSignInStart) | ({ ok: false } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        const { workspace, userId } = await requireProviders()
        const start = await startGrokSignIn(workspace.id)
        return { ok: true, ticket: mintGrokSignIn(userId, workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    } catch (err) {
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

export async function pollGrokSignInAction(input: GrokSignInPollInput): Promise<GrokSignInPoll | ({ status: 'error' } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        const { workspace, userId } = await requireProviders()
        const { ticket, connectionId, name } = grokSignInPollInputSchema.parse(input)
        const answer = await grokKeysWhenApproved(openGrokSignIn(ticket, userId, workspace.id).deviceCode)
        if (!('keys' in answer)) return answer
        return { status: 'connected', connectionId: await storeGrokSignIn(workspace.id, answer.keys, { connectionId, name }) }
    } catch (err) {
        if (err instanceof NoPlanError) return { status: 'error', ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { status: 'error', ...refusalOf(err, 'deviceAuthFailed') }
    }
}

// A Google AI plan signs in on the machine: the hub starts it, hands the link out under a sealed ticket
// that names the machine's session, and relays the code pasted back. The machine creates the connection
// itself: no token ever reaches the hub or the browser. Held to the AI providers permission, as every
// other change to them. A new link lets the previous one go.
export async function startAntigravitySignInAction(previousTicket?: string): Promise<({ ok: true } & AntigravitySignInStart) | ({ ok: false } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        const { workspace, userId } = await requireProviders()
        const previous = previousTicket ? previousSignInId(() => openAntigravitySignIn(previousTicket, userId, workspace.id)) : undefined
        const start = await startAntigravitySignIn(workspace.id, previous)
        return { ok: true, ticket: mintAntigravitySignIn(userId, workspace.id, start), verificationUrl: start.verificationUrl, expiresAt: start.expiresAt }
    } catch (err) {
        if (err instanceof NoPlanError) return { ok: false, ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

// A ticket that no longer opens (expired, another tab) has nothing left to let go of.
function previousSignInId(openTicket: () => { signInId: string }): string | undefined {
    try {
        return openTicket().signInId
    } catch {
        return undefined
    }
}

export async function finishAntigravitySignInAction(input: AntigravitySignInFinishInput): Promise<({ ok: true; connectionId: string }) | ({ ok: false } & ActionRefusal)> {
    try {
        const { workspace, userId } = await requireProviders()
        const { ticket, code, connectionId, name } = antigravitySignInFinishInputSchema.parse(input)
        const signInId = openedAntigravitySignIn(ticket, userId, workspace.id)
        return { ok: true, connectionId: await finishAntigravitySignIn(workspace.id, { signInId, code, connectionId, name }) }
    } catch (err) {
        return { ok: false, ...refusalOf(err, 'signInDidNotGoThrough') }
    }
}

// The dialog closed before the code came: the machine lets its sign-in go now rather than in ten minutes.
export async function cancelAntigravitySignInAction(ticket: string): Promise<void> {
    try {
        const { workspace, userId } = await requireProviders()
        const signInId = previousSignInId(() => openAntigravitySignIn(ticket, userId, workspace.id))
        if (signInId) await cancelAntigravitySignIn(workspace.id, signInId)
    } catch {
        // Nothing to undo: the machine lets the sign-in go on its own.
    }
}

// A Kimi Code plan signs in on the machine too, with a device code: the hub starts it, hands out Kimi's
// link and code under a sealed ticket that names the machine's session, then polls the machine until the
// person has approved it on kimi.ai. The machine stores the connection itself: no token ever reaches
// the hub or the browser. Admins only, as every other change to the AI providers. A new code lets the
// previous one go.
export async function startKimiSignInAction(previousTicket?: string): Promise<({ ok: true } & KimiSignInStart) | ({ ok: false } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        const { workspace, userId } = await requireProviders()
        const previous = previousTicket ? previousSignInId(() => openKimiSignIn(previousTicket, userId, workspace.id)) : undefined
        const start = await startKimiSignIn(workspace.id, previous)
        return { ok: true, ticket: mintKimiSignIn(userId, workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    } catch (err) {
        if (err instanceof NoPlanError) return { ok: false, ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

export async function pollKimiSignInAction(input: KimiSignInPollInput): Promise<KimiSignInPoll | ({ status: 'error' } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        const { workspace, userId } = await requireProviders()
        const { ticket, connectionId, name } = kimiSignInPollInputSchema.parse(input)
        const opened = openedKimiSignIn(ticket, userId, workspace.id)
        return await pollKimiSignIn(workspace.id, { signInId: opened.signInId, connectionId, name: name ?? opened.name })
    } catch (err) {
        if (err instanceof NoPlanError) return { status: 'error', ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { status: 'error', ...refusalOf(err, 'signInDidNotGoThrough') }
    }
}

// The dialog closed before Kimi approved: the machine lets its sign-in go now rather than in half an hour.
export async function cancelKimiSignInAction(ticket: string): Promise<void> {
    try {
        const { workspace, userId } = await requireProviders()
        const signInId = previousSignInId(() => openKimiSignIn(ticket, userId, workspace.id))
        if (signInId) await cancelKimiSignIn(workspace.id, signInId)
    } catch {
        // Nothing to undo: the machine lets the sign-in go on its own.
    }
}
