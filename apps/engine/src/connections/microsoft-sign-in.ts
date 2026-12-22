import { DEFAULT_CONNECTION_MODELS, MICROSOFT_DEVICE_AUTHORITY, MICROSOFT_DEVICE_CLIENT_ID, MICROSOFT_DEVICE_SCOPES, PROVIDER_LABELS, type MicrosoftSignInStatus } from '@rerun/contracts'
import { copilotEndpoint } from '../agents/microsoft/endpoints.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { recordCliModels } from './cli-models.js'
import { provisionCopilotAgent } from './microsoft-agent.js'
import { MICROSOFT_MODELS_KEY, probeCopilotModels } from './microsoft-models.js'
import { MICROSOFT_ACCOUNT_KEY, MICROSOFT_AGENT_KEY, MICROSOFT_TOKEN_KEY, redeemMicrosoftDeviceGrant } from './microsoft-token.js'
import { getConnection, listConnections } from './registry.js'
import { createConnection, updateConnectionKeys } from './store.js'
import type { LoadedConnection } from './types.js'

// A Microsoft 365 Copilot sign-in, led by the box with the OAuth device code flow. The person types a
// short code on `login.microsoft.com/device` in their own browser (two-step included) and the box polls
// Microsoft for the approval, then makes the connection. No browser runs on the box, and no token ever
// reaches the hub.
const SIGN_IN_TTL_MS = 15 * 60_000
const MAX_SESSIONS = 4
const DEVICE_TIMEOUT_MS = 15_000
const SLOW_DOWN_STEP_MS = 5_000

export type MicrosoftSignInErrorCode = 'expired' | 'code_refused' | 'code_blocked' | 'declined' | 'account_already_connected' | 'not_microsoft' | 'busy'

export class MicrosoftSignInError extends Error {
    constructor(
        readonly code: MicrosoftSignInErrorCode,
        message: string
    ) {
        super(message)
        this.name = 'MicrosoftSignInError'
    }
}

type Session = {
    id: string
    deviceCode: string
    intervalMs: number
    expiresAt: number
    target: { connectionId?: string; name?: string }
    status: MicrosoftSignInStatus
    stopped: boolean
    timer: NodeJS.Timeout
}

const sessions = new Map<string, Session>()

type DeviceStart = { device_code: string; user_code: string; verification_uri: string; expires_in: number; interval?: number }

// Entra tells a tenant that forbids the device code flow apart by these codes (Conditional Access,
// `AADSTS53003` / `530033`, or the flow turned off, `AADSTS50199`): a sign-in Rerun cannot offer there.
const BLOCKED_ERROR_CODES = new Set([53003, 530033, 50199])

async function form(path: string, params: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> } | null> {
    try {
        const res = await fetch(copilotEndpoint(`${MICROSOFT_DEVICE_AUTHORITY}${path}`), {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
            body: new URLSearchParams({ client_id: MICROSOFT_DEVICE_CLIENT_ID, ...params }),
            redirect: 'error',
            signal: AbortSignal.timeout(DEVICE_TIMEOUT_MS),
        })
        return { status: res.status, body: (await res.json().catch(() => ({}))) as Record<string, unknown> }
    } catch {
        return null
    }
}

function forget(session: Session): void {
    session.stopped = true
    clearTimeout(session.timer)
    sessions.delete(session.id)
}

function fail(session: Session, code: MicrosoftSignInErrorCode): void {
    session.stopped = true
    session.status = { state: 'failed', connectionId: null, error: code }
}

export type BoxMicrosoftSignIn = { signInId: string; userCode: string; verificationUrl: string; pollIntervalMs: number; expiresAt: number }

export async function startMicrosoftSignIn({ connectionId, name }: { connectionId?: string; name?: string }): Promise<BoxMicrosoftSignIn> {
    if (connectionId && (await getConnection(connectionId)).config.provider !== 'microsoft') throw new MicrosoftSignInError('not_microsoft', 'This connection is not Microsoft 365 Copilot')
    if (sessions.size >= MAX_SESSIONS) {
        const oldest = [...sessions.values()].find(session => session.status.state !== 'connecting')
        if (!oldest) throw new MicrosoftSignInError('busy', 'Too many Microsoft sign-ins in progress on this machine')
        forget(oldest)
    }
    const start = await form('/oauth2/v2.0/devicecode', { scope: MICROSOFT_DEVICE_SCOPES })
    if (!start || start.status !== 200 || typeof start.body.device_code !== 'string') {
        logger.warn({ status: start?.status ?? null, ...refusalOf(start?.body ?? {}) }, 'microsoft sign-in not started')
        if (start && isBlocked(start.body)) throw new MicrosoftSignInError('code_blocked', 'This Microsoft organization blocks the sign-in by code')
        throw new MicrosoftSignInError('code_refused', `Microsoft did not start the sign-in: ${String(start?.body.error_description ?? start?.body.error ?? start?.status ?? 'unreachable').split('\n')[0]}`)
    }
    const device = start.body as DeviceStart
    const id = newId()
    const session: Session = {
        id,
        deviceCode: device.device_code,
        intervalMs: Math.max((device.interval ?? 5) * 1000, SLOW_DOWN_STEP_MS),
        expiresAt: Date.now() + Math.min(device.expires_in * 1000, SIGN_IN_TTL_MS),
        target: { connectionId, name },
        status: { state: 'waiting', connectionId: null, error: null },
        stopped: false,
        timer: setTimeout(() => {
            if (session.status.state === 'waiting') expireUnapproved(session)
            forget(session)
        }, SIGN_IN_TTL_MS),
    }
    session.timer.unref()
    sessions.set(id, session)
    void poll(session)
    return { signInId: id, userCode: device.user_code, verificationUrl: device.verification_uri, pollIntervalMs: session.intervalMs, expiresAt: session.expiresAt }
}

function isBlocked(body: Record<string, unknown>): boolean {
    return Array.isArray(body.error_codes) && body.error_codes.some(code => BLOCKED_ERROR_CODES.has(Number(code)))
}

// What Microsoft said when it refused, for the log: never a token nor the device code.
function refusalOf(body: Record<string, unknown>): { error: unknown; errorCodes: unknown; description: string | null } {
    return { error: body.error ?? null, errorCodes: body.error_codes ?? null, description: typeof body.error_description === 'string' ? body.error_description.split('\n')[0]!.trim() : null }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms).unref())

// Polls Microsoft for the person's approval, then turns the grant into the connection. One access token
// lives about 88 minutes; the device code itself lives about fifteen minutes, when the session is let go.
async function poll(session: Session): Promise<void> {
    while (!session.stopped && Date.now() < session.expiresAt) {
        await sleep(session.intervalMs)
        if (session.stopped || Date.now() >= session.expiresAt) break
        const posted = await form('/oauth2/v2.0/token', { grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: session.deviceCode })
        if (!posted) continue
        if (posted.status === 200 && typeof posted.body.refresh_token === 'string') {
            return void (await approve(session, posted.body.refresh_token).catch(err => logger.warn({ signIn: session.id, err: err instanceof Error ? err.message : String(err) }, 'microsoft sign-in approval crashed')))
        }
        const error = typeof posted.body.error === 'string' ? posted.body.error : ''
        if (error === 'authorization_pending') continue
        if (error === 'slow_down') {
            session.intervalMs += SLOW_DOWN_STEP_MS
            continue
        }
        const code: MicrosoftSignInErrorCode = error === 'authorization_declined' ? 'declined' : error === 'expired_token' ? 'expired' : isBlocked(posted.body) ? 'code_blocked' : 'code_refused'
        logger.warn({ signIn: session.id, status: posted.status, code, ...refusalOf(posted.body) }, 'microsoft sign-in refused')
        return fail(session, code)
    }
    if (!session.stopped && session.status.state === 'waiting') {
        expireUnapproved(session)
        fail(session, 'expired')
    }
}

// A code nobody approved in time: Microsoft never says so, the code just runs out (a personal account
// turned away on Microsoft's page ends here too).
function expireUnapproved(session: Session): void {
    logger.warn({ signIn: session.id }, 'microsoft sign-in expired unapproved')
}

async function assertAccountFree(account: string, except: string | undefined): Promise<void> {
    if (!account) return
    const taken = (await listConnections()).find(connection => connection.id !== except && connection.config.provider === 'microsoft' && connection.env[MICROSOFT_ACCOUNT_KEY] === account)
    if (taken) throw new MicrosoftSignInError('account_already_connected', `This Microsoft account is already connected here (${taken.config.name})`)
}

// The models the licence serves, then the Copilot Studio agent: both read with the new sign-in. A failure
// of either leaves a connection that runs, on the whole list and without the agent, and says so in the log.
async function prepareAccount(connection: LoadedConnection): Promise<void> {
    const probe = await probeCopilotModels(connection.env[MICROSOFT_TOKEN_KEY] ?? '')
    const served = probe.served.length ? probe.served : DEFAULT_CONNECTION_MODELS.microsoft
    recordCliModels(connection.id, served, null, false)
    const agentId = await provisionCopilotAgent(connection).catch(err => {
        logger.warn({ connection: connection.id, err: err instanceof Error ? err.message : String(err) }, 'copilot agent not provisioned')
        return null
    })
    await updateConnectionKeys(connection.id, { set: { [MICROSOFT_MODELS_KEY]: served.join(','), ...(agentId ? { [MICROSOFT_AGENT_KEY]: agentId } : {}) }, remove: [] })
}

async function approve(session: Session, refreshToken: string): Promise<void> {
    if (session.status.state === 'connecting' || session.status.state === 'connected') return
    session.status = { state: 'connecting', connectionId: null, error: null }
    try {
        const keys = await redeemMicrosoftDeviceGrant(refreshToken).catch(error => {
            throw error instanceof MicrosoftSignInError ? error : new MicrosoftSignInError('code_refused', error instanceof Error ? error.message : String(error))
        })
        await assertAccountFree(keys[MICROSOFT_ACCOUNT_KEY] ?? '', session.target.connectionId)
        let connection: LoadedConnection
        if (session.target.connectionId) {
            await updateConnectionKeys(session.target.connectionId, { set: keys, remove: [] })
            connection = await getConnection(session.target.connectionId)
        } else {
            connection = await createConnection({ name: session.target.name ?? PROVIDER_LABELS.microsoft, provider: 'microsoft', models: DEFAULT_CONNECTION_MODELS.microsoft, extraModels: [], keys }, newId())
        }
        await prepareAccount(connection)
        session.status = { state: 'connected', connectionId: connection.id, error: null }
    } catch (error) {
        const code = error instanceof MicrosoftSignInError ? error.code : 'code_refused'
        logger.warn({ signIn: session.id, code, err: error instanceof Error ? error.message : String(error) }, 'microsoft sign-in not completed')
        fail(session, code)
    }
}

function liveSession(signInId: string): Session {
    const session = sessions.get(signInId)
    if (!session || session.expiresAt < Date.now()) throw new MicrosoftSignInError('expired', 'This Microsoft sign-in has expired: start it again')
    return session
}

export function microsoftSignInStatus(signInId: string): MicrosoftSignInStatus {
    return liveSession(signInId).status
}

export function cancelMicrosoftSignIn(signInId: string): void {
    const session = sessions.get(signInId)
    if (session && session.status.state !== 'connecting') forget(session)
}
