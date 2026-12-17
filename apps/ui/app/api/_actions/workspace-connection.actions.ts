'use server'

import { actorFromContext } from '@/app/api/_auth/access'
import { requireAdminContext, requireWorkspaceContext, requireWorkspaceId } from '@/app/api/_auth/ownership'
import { enableSmartRoutingForAllCoworkers, type SmartRoutingForAll } from '@/app/api/_services/agent-model.service'
import {
    claudeKeysFromCode,
    codexKeysWhenApproved,
    createAiConnection,
    grokKeysWhenApproved,
    deleteAiConnection,
    getAiConnectionUsage,
    listAiConnectionsWithOffers,
    probeCustomEndpoint,
    setWorkspaceBackupModels,
    setWorkspaceRoutes,
    setWorkspaceDefaultModel,
    startClaudeSignIn,
    startCodexSignIn,
    startGrokSignIn,
    storeGrokSignIn,
    updateAiConnection,
    updateAiConnectionKeys,
    type AiConnectionsList,
} from '@/app/api/_services/ai-connection.service'
import { cancelAntigravitySignIn, finishAntigravitySignIn, openedAntigravitySignIn, startAntigravitySignIn } from '@/app/api/_services/antigravity-sign-in.service'
import { NoPlanError } from '@/app/api/_services/capacity.service'
import { readModelPins, setModelPin } from '@/app/api/_services/model-pins.service'
import type { ClaudeOAuthStart } from '@/lib/engine/claude-oauth'
import type { CodexDeviceAuthStart } from '@/lib/engine/codex-oauth'
import { mintAntigravitySignIn, mintGrokSignIn, openAntigravitySignIn, openGrokSignIn } from '@/lib/engine/sign-in-ticket'
import type { BoxBackupModels, BoxConnection, BoxConnectionUsage, BoxDefault, CreateBoxConnectionInput, UpdateBoxConnectionInput } from '@/lib/engine/types'
import { NO_BOX_BACKUPS, NO_BOX_ROUTES, antigravitySignInFinishInputSchema, boxRoutesSchema, type AntigravitySignInFinishInput, type AntigravitySignInStart, customProbeInputSchema, grokSignInPollInputSchema, modelPinInputSchema, type BoxRoutes, type CustomProbeInput, type ModelChoice, type ModelPinInput, type CustomProbeResult, type GrokSignInPoll, type GrokSignInPollInput, type GrokSignInStart } from '@rerun/contracts'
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

async function requireProvidersAdminWorkspaceId(): Promise<number> {
    return (await requireAdminContext('adminOnlyAiProviders')).workspace.id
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
        return { connections: [], default: null, backups: NO_BOX_BACKUPS, routes: NO_BOX_ROUTES, opencodeOffered: false, customOffered: false, grokOffered: false, antigravityOffered: false, azureOffered: false, azureSignInOffered: false, routingOffered: false }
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
        await requireFeatureContext('modelPicker')
        await setWorkspaceDefaultModel(await requireProvidersAdminWorkspaceId(), pick)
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
        await requireFeatureContext('aiProviders')
        await setWorkspaceRoutes(await requireProvidersAdminWorkspaceId(), parsed.data)
        return { success: true }
    } catch (err) {
        return refused(err, 'setRoutesFailed')
    }
}

export async function enableSmartRoutingForAllAction(): Promise<({ success: true } & SmartRoutingForAll) | Refusal> {
    try {
        await requireFeatureContext('aiProviders')
        const ctx = await requireAdminContext('adminOnlyAiProviders')
        return { success: true, ...(await enableSmartRoutingForAllCoworkers(actorFromContext(ctx), ctx.workspace.id)) }
    } catch (err) {
        return refused(err, 'smartRoutingForAllFailed')
    }
}

export async function setBackupModelsAction(next: BoxBackupModels): Promise<Result> {
    try {
        await requireFeatureContext('aiProviders')
        await setWorkspaceBackupModels(await requireProvidersAdminWorkspaceId(), next)
        return { success: true }
    } catch (err) {
        return refused(err, 'setBackupModelsFailed')
    }
}

export async function createAiConnectionAction(params: CreateBoxConnectionInput): Promise<CreateResult> {
    try {
        await requireFeatureContext('aiProviders')
        return { success: true, connection: await createAiConnection(await requireProvidersAdminWorkspaceId(), params) }
    } catch (err) {
        if (err instanceof NoPlanError) return refusedNoPlan(err, 'trialToConnectClaude')
        return refused(err, 'createConnectionFailed')
    }
}

export async function updateAiConnectionAction(id: string, patch: UpdateBoxConnectionInput): Promise<{ success: true; connection: BoxConnection } | Refusal> {
    try {
        await requireFeatureContext('aiProviders')
        return { success: true, connection: await updateAiConnection(await requireProvidersAdminWorkspaceId(), id, patch) }
    } catch (err) {
        return refused(err, 'updateConnectionFailed')
    }
}

export async function updateAiConnectionKeysAction(id: string, body: { set?: Record<string, string>; remove?: string[] }): Promise<Result> {
    try {
        await requireFeatureContext('aiProviders')
        await updateAiConnectionKeys(await requireProvidersAdminWorkspaceId(), id, body)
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
        await requireFeatureContext('aiProviders')
        return { success: true, released: await deleteAiConnection(await requireProvidersAdminWorkspaceId(), id) }
    } catch (err) {
        return refused(err, 'deleteConnectionFailed')
    }
}

// The exchange returns the keys rather than persisting them: the caller either creates a
// connection with them or patches an existing one, and only it knows which.

export async function startClaudeOAuthAction(): Promise<ClaudeOAuthStart> {
    await requireFeatureContext('aiProviders')
    return startClaudeSignIn()
}

export async function exchangeClaudeSubscriptionAction(code: string, verifier: string, state: string): Promise<{ success: true; keys: Record<string, string> } | Refusal> {
    try {
        await requireFeatureContext('aiProviders')
        return { success: true, keys: await claudeKeysFromCode(code, verifier, state) }
    } catch (err) {
        return refused(err, 'tokenExchangeFailed')
    }
}

export async function startCodexDeviceAuthAction(): Promise<({ ok: true } & CodexDeviceAuthStart) | ActionFailure> {
    try {
        await requireFeatureContext('aiProviders')
        return { ok: true, ...(await startCodexSignIn()) }
    } catch (err) {
        return failureOf(err, 'couldNotStartConnection')
    }
}

export async function pollCodexDeviceAuthAction(deviceAuthId: string, userCode: string): Promise<{ status: 'pending' } | { status: 'ok'; keys: Record<string, string> } | ({ status: 'error' } & ActionRefusal)> {
    try {
        await requireFeatureContext('aiProviders')
        const keys = await codexKeysWhenApproved(deviceAuthId, userCode)
        return keys ? { status: 'ok', keys } : { status: 'pending' }
    } catch (err) {
        return { status: 'error', ...refusalOf(err, 'deviceAuthFailed') }
    }
}

// The Grok sign-in runs on the same sealed ticket as the app's, and the hub stores the connection the
// moment it is approved: unlike the two above, no key ever comes back to the browser. Admins only, as
// every other change to the workspace's AI providers.
export async function startGrokSignInAction(): Promise<({ ok: true } & GrokSignInStart) | ({ ok: false } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        await requireFeatureContext('aiProviders')
        const { workspace, userId } = await requireAdminContext('adminOnlyAiProviders')
        const start = await startGrokSignIn(workspace.id)
        return { ok: true, ticket: mintGrokSignIn(userId, workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    } catch (err) {
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

export async function pollGrokSignInAction(input: GrokSignInPollInput): Promise<GrokSignInPoll | ({ status: 'error' } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        await requireFeatureContext('aiProviders')
        const { workspace, userId } = await requireAdminContext('adminOnlyAiProviders')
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
// itself: no token ever reaches the hub or the browser. Admins only, as every other change to the AI
// providers. A new link lets the previous one go.
export async function startAntigravitySignInAction(previousTicket?: string): Promise<({ ok: true } & AntigravitySignInStart) | ({ ok: false } & ActionRefusal & { reason?: 'no_plan' })> {
    try {
        await requireFeatureContext('aiProviders')
        const { workspace, userId } = await requireAdminContext('adminOnlyAiProviders')
        const previous = previousTicket ? previousSignInId(previousTicket, userId, workspace.id) : undefined
        const start = await startAntigravitySignIn(workspace.id, previous)
        return { ok: true, ticket: mintAntigravitySignIn(userId, workspace.id, start), verificationUrl: start.verificationUrl, expiresAt: start.expiresAt }
    } catch (err) {
        if (err instanceof NoPlanError) return { ok: false, ...refusal(err.code === 'managedWorkspacePaused' ? err.code : 'trialToConnectModel'), reason: 'no_plan' }
        return { ok: false, ...refusalOf(err, 'couldNotStartConnection') }
    }
}

// A ticket that no longer opens (expired, another tab) has nothing left to let go of.
function previousSignInId(ticket: string, userId: string, workspaceId: number): string | undefined {
    try {
        return openAntigravitySignIn(ticket, userId, workspaceId).signInId
    } catch {
        return undefined
    }
}

export async function finishAntigravitySignInAction(input: AntigravitySignInFinishInput): Promise<({ ok: true; connectionId: string }) | ({ ok: false } & ActionRefusal)> {
    try {
        await requireFeatureContext('aiProviders')
        const { workspace, userId } = await requireAdminContext('adminOnlyAiProviders')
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
        const { workspace, userId } = await requireAdminContext('adminOnlyAiProviders')
        const signInId = previousSignInId(ticket, userId, workspace.id)
        if (signInId) await cancelAntigravitySignIn(workspace.id, signInId)
    } catch {
        // Nothing to undo: the machine lets the sign-in go on its own.
    }
}
