import { z } from 'zod'
import { customProbeResultSchema, microsoftSignInStatusSchema, type BoxRoutes, type ModelRoute, type CustomProbeInput, type CustomProbeResult, type MicrosoftSignInStatus, type ModelRetirement } from '@rerun/contracts'

import {
    boxConnectionSchema,
    boxConnectionsListSchema,
    connectionUsageSchema,
    deleteConnectionResultSchema,
    engineAgentKeysListSchema,
    type BoxBackupModels,
    type BoxConnection,
    type BoxConnectionsList,
    type BoxConnectionUsage,
    type BoxDefault,
    type CreateBoxConnectionInput,
    type EngineConnection,
    type UpdateBoxConnectionInput,
} from '../types'
import { request } from './http'

// The AI provider credentials a box holds. Values are never returned by any of these: the engine
// answers with key names and a `connected` flag, so a credential only ever travels inbound.

// `fresh` waits (5 s at most) for the plan usage readings the list starts, for the screen that
// shows them. An engine that predates it ignores it and answers with what it holds.
export async function listConnections(conn: EngineConnection, init: RequestInit = {}, { fresh = false }: { fresh?: boolean } = {}): Promise<BoxConnectionsList> {
    return request(conn, fresh ? '/connections?fresh=1' : '/connections', { ...init, method: 'GET' }, d => boxConnectionsListSchema.parse(d))
}

// The pair every agent that picked no model of its own runs on. `null` clears it.
export async function setBoxDefault(conn: EngineConnection, pick: BoxDefault | null): Promise<void> {
    if (!pick) {
        await request(conn, '/connections/default', { method: 'DELETE' }, () => undefined)
        return
    }
    await request(conn, '/connections/default', { method: 'PUT', body: JSON.stringify(pick) }, () => undefined)
}

// The whole list at once: its order is the setting.
export async function setBoxBackups(conn: EngineConnection, next: BoxBackupModels): Promise<void> {
    await request(conn, '/connections/backups', { method: 'PUT', body: JSON.stringify(next) }, () => undefined)
}

// Smart routing: its switch and the whole list at once, like the backups.
export async function setBoxRoutes(conn: EngineConnection, next: BoxRoutes): Promise<void> {
    await request(conn, '/connections/routes', { method: 'PUT', body: JSON.stringify(next) }, () => undefined)
}

// The whole list of one Box, null to send it back to the workspace's routes.
export async function setSpaceRoutes(conn: EngineConnection, spaceId: string, routes: ModelRoute[] | null): Promise<void> {
    await request(conn, `/connections/space-routes/${encodeURIComponent(spaceId)}`, { method: 'PUT', body: JSON.stringify({ routes }) }, () => undefined)
}

// The engine stores a connection, then reads what it serves before it answers: a subscription's own
// models and limits, a custom endpoint's catalog at its new address. 10 s at worst.
const CONNECTION_WRITE_TIMEOUT_MS = 20_000

// The probe tries the address as typed and, for a loopback one, the Docker host after it; asking a
// model for one token on a slow local server can take a while on top.
const PROBE_TIMEOUT_MS = 75_000

export async function createConnection(conn: EngineConnection, params: CreateBoxConnectionInput): Promise<BoxConnection> {
    return request(conn, '/connections', { method: 'POST', body: JSON.stringify(params), signal: AbortSignal.timeout(CONNECTION_WRITE_TIMEOUT_MS) }, d => boxConnectionSchema.parse(d))
}

// A new address on a custom endpoint is probed by the engine before it is kept.
export async function patchConnection(conn: EngineConnection, id: string, patch: UpdateBoxConnectionInput): Promise<BoxConnection> {
    const timeout = patch.baseUrl ? PROBE_TIMEOUT_MS : CONNECTION_WRITE_TIMEOUT_MS
    return request(conn, `/connections/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch), signal: AbortSignal.timeout(timeout) }, d => boxConnectionSchema.parse(d))
}

// Models their provider stopped serving, moved to their successors on every pin of the box. Only a box
// that lists ENGINE_CAPABILITY_MODEL_CATALOG answers it.
export async function retireModels(conn: EngineConnection, retirements: ModelRetirement[]): Promise<{ agentsMoved: number }> {
    return request(conn, '/connections/retired-models', { method: 'POST', body: JSON.stringify({ retirements }), signal: AbortSignal.timeout(CONNECTION_WRITE_TIMEOUT_MS) }, d => z.object({ agentsMoved: z.number() }).parse(d))
}

export async function probeCustomEndpoint(conn: EngineConnection, input: CustomProbeInput): Promise<CustomProbeResult> {
    return request(conn, '/connections/probe', { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) }, d => customProbeResultSchema.parse(d))
}

export async function updateConnectionKeys(conn: EngineConnection, id: string, body: { set?: Record<string, string>; remove?: string[] }): Promise<string[]> {
    return request(conn, `/connections/${encodeURIComponent(id)}/keys`, { method: 'PATCH', body: JSON.stringify(body), signal: AbortSignal.timeout(CONNECTION_WRITE_TIMEOUT_MS) }, d => engineAgentKeysListSchema.parse(d).keys)
}

export async function getConnectionUsage(conn: EngineConnection, id: string): Promise<BoxConnectionUsage> {
    return request(conn, `/connections/${encodeURIComponent(id)}/usage`, { method: 'GET' }, d => connectionUsageSchema.parse(d))
}

// Answers with what the delete released rather than a bare 204: agents and automations that named
// this connection are back on the Box default, and the UI is the only place that can say so.
export async function deleteConnection(conn: EngineConnection, id: string): Promise<BoxConnectionUsage> {
    return request(conn, `/connections/${encodeURIComponent(id)}`, { method: 'DELETE' }, d => deleteConnectionResultSchema.parse(d).released)
}

// A Google AI plan signs in on the machine itself: only the CLI process that printed Google's link can
// redeem the code Google shows. The tokens stay there; the hub only relays the link and the code.
export type AntigravitySignInSession = { signInId: string; verificationUrl: string; expiresAt: number }

const antigravitySignInSessionSchema = z.object({ signInId: z.string(), verificationUrl: z.string(), expiresAt: z.number() })

// The CLI unpacks itself before it prints the link, and the first sign-in of a machine downloads it.
const AGY_SIGN_IN_START_TIMEOUT_MS = 180_000
// Google checks the code (up to a minute), then the machine starts the CLI on the new connection to
// read the account's tier, models and limits (a cold start, up to three minutes at worst).
const AGY_SIGN_IN_CODE_TIMEOUT_MS = 240_000

export async function startAntigravitySignIn(conn: EngineConnection): Promise<AntigravitySignInSession> {
    return request(conn, '/connections/antigravity/sign-in', { method: 'POST', body: '{}', signal: AbortSignal.timeout(AGY_SIGN_IN_START_TIMEOUT_MS) }, d => antigravitySignInSessionSchema.parse(d))
}

export async function submitAntigravitySignInCode(conn: EngineConnection, signInId: string, input: { code: string; connectionId?: string; name?: string }): Promise<BoxConnection> {
    return request(conn, `/connections/antigravity/sign-in/${encodeURIComponent(signInId)}/code`, { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(AGY_SIGN_IN_CODE_TIMEOUT_MS) }, d => boxConnectionSchema.parse(d))
}

export async function cancelAntigravitySignIn(conn: EngineConnection, signInId: string): Promise<void> {
    await request(conn, `/connections/antigravity/sign-in/${encodeURIComponent(signInId)}`, { method: 'DELETE' }, () => undefined)
}

// A Kimi Code plan signs in on the machine too, with a device code: `kimi login` prints Kimi's link
// and code, then waits for the person to approve it on kimi.ai. The machine stores the connection on
// the poll that finds the CLI done, so the tokens never leave it.
export type KimiSignInSession = { signInId: string; verificationUrl: string; userCode: string; expiresAt: number; pollIntervalMs: number }
export type KimiSignInPollAnswer = { status: 'pending' } | { status: 'connected'; connectionId: string }

const kimiSignInSessionSchema = z.object({ signInId: z.string(), verificationUrl: z.string(), userCode: z.string(), expiresAt: z.number(), pollIntervalMs: z.number() })
const kimiSignInPollAnswerSchema = z.discriminatedUnion('status', [z.object({ status: z.literal('pending') }), z.object({ status: z.literal('connected'), connectionId: z.string() })])

// The first sign-in of a machine downloads the CLI before it waits (30 s at most) for Kimi's code.
const KIMI_SIGN_IN_START_TIMEOUT_MS = 180_000
// The poll that finds the code approved stores the connection, then starts the CLI on it to read the
// account's models and limits: a cold start, like Antigravity's.
const KIMI_SIGN_IN_POLL_TIMEOUT_MS = 240_000

export async function startKimiSignIn(conn: EngineConnection): Promise<KimiSignInSession> {
    return request(conn, '/connections/kimi/sign-in', { method: 'POST', body: '{}', signal: AbortSignal.timeout(KIMI_SIGN_IN_START_TIMEOUT_MS) }, d => kimiSignInSessionSchema.parse(d))
}

export async function pollKimiSignIn(conn: EngineConnection, signInId: string, target: { connectionId?: string; name?: string }): Promise<KimiSignInPollAnswer> {
    return request(conn, `/connections/kimi/sign-in/${encodeURIComponent(signInId)}/poll`, { method: 'POST', body: JSON.stringify(target), signal: AbortSignal.timeout(KIMI_SIGN_IN_POLL_TIMEOUT_MS) }, d => kimiSignInPollAnswerSchema.parse(d))
}

export async function cancelKimiSignIn(conn: EngineConnection, signInId: string): Promise<void> {
    await request(conn, `/connections/kimi/sign-in/${encodeURIComponent(signInId)}`, { method: 'DELETE' }, () => undefined)
}

// A Microsoft 365 Copilot licence signs in on the machine too, with the device code flow: the person
// types `userCode` on `verificationUrl` in their own browser, and the machine polls for the approval and
// turns the grant into the connection.
export type MicrosoftSignInSession = { signInId: string; userCode: string; verificationUrl: string; pollIntervalMs: number; expiresAt: number }

const microsoftSignInSessionSchema = z.object({ signInId: z.string(), userCode: z.string(), verificationUrl: z.string(), pollIntervalMs: z.number(), expiresAt: z.number() })

// Asking Microsoft for the device code takes a moment; the box then polls for the approval on its own.
const MICROSOFT_SIGN_IN_START_TIMEOUT_MS = 30_000

export async function startMicrosoftSignIn(conn: EngineConnection, input: { connectionId?: string; name?: string }): Promise<MicrosoftSignInSession> {
    return request(conn, '/connections/microsoft/sign-in', { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(MICROSOFT_SIGN_IN_START_TIMEOUT_MS) }, d => microsoftSignInSessionSchema.parse(d))
}

export async function readMicrosoftSignIn(conn: EngineConnection, signInId: string): Promise<MicrosoftSignInStatus> {
    return request(conn, `/connections/microsoft/sign-in/${encodeURIComponent(signInId)}`, {}, d => microsoftSignInStatusSchema.parse(d))
}

export async function cancelMicrosoftSignIn(conn: EngineConnection, signInId: string): Promise<void> {
    await request(conn, `/connections/microsoft/sign-in/${encodeURIComponent(signInId)}`, { method: 'DELETE' }, () => undefined)
}
