import { MICROSOFT_AUTHORITY, MICROSOFT_COPILOT_SCOPES, MICROSOFT_OAUTH_CLIENT_ID } from '@rerun/contracts'
import { connectionEnvPath } from '../config/paths.js'
import { readEnvFile, writeEnvFile } from '../lib/env-file.js'
import { jwtClaims } from '../lib/jwt.js'
import { logger } from '../lib/logger.js'
import { withRetry } from '../lib/retry.js'
import { copilotEndpoint } from '../agents/microsoft/endpoints.js'
import { forgetCredentialRejected, recordCredentialRejected } from './credential-rejections.js'
import { withConnectionLock } from './lock.js'
import type { LoadedConnection } from './types.js'

// The keys of a Microsoft 365 Copilot connection's `.env`.
export const MICROSOFT_TOKEN_KEY = 'MICROSOFT_OAUTH_TOKEN'
const MICROSOFT_REFRESH_KEY = 'MICROSOFT_OAUTH_REFRESH_TOKEN'
const MICROSOFT_EXPIRES_KEY = 'MICROSOFT_OAUTH_EXPIRES_AT'
// The account it signed in as (its `upn`, else its object id): one account per connection.
export const MICROSOFT_ACCOUNT_KEY = 'MICROSOFT_ACCOUNT'
// The Copilot Studio agent created with that account (`{TitleId}.{botId}.gpt.default`).
export const MICROSOFT_AGENT_KEY = 'MICROSOFT_AGENT_ID'

const TOKEN_URL = `${MICROSOFT_AUTHORITY}/oauth2/v2.0/token`
// Access tokens live about 88 minutes (measured): two minutes ahead leaves a turn room to land.
const REFRESH_SKEW_MS = 2 * 60_000
const FAILED_REFRESH_BACKOFF_MS = 30_000
const RETRY_DELAYS_MS = [1_000, 4_000]
const REQUEST_TIMEOUT_MS = 15_000

// Entra's answers to a refresh token it will never honour again.
const DEAD_GRANT_ERRORS = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client', 'interaction_required'])

class MicrosoftAuthError extends Error {
    constructor(readonly kind: 'signedOut' | 'unavailable') {
        super(kind === 'signedOut' ? 'Microsoft sign-in expired (401): sign in to Microsoft 365 Copilot again in AI providers.' : 'Microsoft sign-in service unavailable: try again in a moment.')
        this.name = 'MicrosoftAuthError'
    }
}

type TokenAnswer = { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; id_token?: unknown; error?: unknown; error_description?: unknown }
type Posted = { status: number; answer: TokenAnswer } | { status: null }

// No `Origin` header: Entra takes a redeem of the web app's client from a browser origin only.
async function postToken(params: Record<string, string>): Promise<Posted> {
    const res = await withRetry(
        () =>
            fetch(copilotEndpoint(TOKEN_URL), {
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
                body: new URLSearchParams({ client_id: MICROSOFT_OAUTH_CLIENT_ID, ...params }),
                redirect: 'error',
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            }),
        { delaysMs: RETRY_DELAYS_MS, retryWhen: res => res.status === 429 || res.status >= 500 },
    ).catch(() => null)
    if (!res) return { status: null }
    return { status: res.status, answer: (await res.json().catch(() => ({}))) as TokenAnswer }
}

function claimsOf(jwt: string): Record<string, unknown> {
    return jwtClaims(jwt) ?? {}
}

function expiryOf(answer: TokenAnswer, accessToken: string): number {
    if (typeof answer.expires_in === 'number' && answer.expires_in > 0) return Date.now() + answer.expires_in * 1000
    const exp = claimsOf(accessToken).exp
    return typeof exp === 'number' ? exp * 1000 : Date.now() + 60 * 60_000
}

export type MicrosoftTokens = Record<string, string>

// The refresh token the device sign-in got with the Office client, redeemed against the chat client for
// the Copilot scopes: the two are of one family (FOCI), so Entra honours the swap.
export async function redeemMicrosoftDeviceGrant(refreshToken: string): Promise<MicrosoftTokens> {
    const posted = await postToken({ grant_type: 'refresh_token', refresh_token: refreshToken, scope: MICROSOFT_COPILOT_SCOPES })
    const access = posted.status === 200 && typeof posted.answer.access_token === 'string' ? posted.answer.access_token : null
    const refresh = posted.status === 200 && typeof posted.answer.refresh_token === 'string' ? posted.answer.refresh_token : null
    if (posted.status === null) throw new MicrosoftAuthError('unavailable')
    if (!access || !refresh) throw new Error(`Microsoft refused the sign-in: ${String(posted.answer.error_description ?? posted.answer.error ?? posted.status).split('\n')[0]}`)
    const claims = claimsOf(access)
    const account = String(claims.upn ?? claims.unique_name ?? claims.preferred_username ?? claims.oid ?? '')
    return { [MICROSOFT_TOKEN_KEY]: access, [MICROSOFT_REFRESH_KEY]: refresh, [MICROSOFT_EXPIRES_KEY]: String(expiryOf(posted.answer, access)), [MICROSOFT_ACCOUNT_KEY]: account.toLowerCase() }
}

const inFlight = new Map<string, Promise<void>>()
const lastFailedAt = new Map<string, number>()

function expiresAt(env: Record<string, string>): number | null {
    const at = Number(env[MICROSOFT_EXPIRES_KEY])
    return env[MICROSOFT_EXPIRES_KEY] && Number.isFinite(at) ? at : null
}

const isFresh = (env: Record<string, string>) => !!env[MICROSOFT_TOKEN_KEY] && (expiresAt(env) ?? 0) - Date.now() > REFRESH_SKEW_MS
const stillValid = (env: Record<string, string>) => !!env[MICROSOFT_TOKEN_KEY] && (expiresAt(env) ?? 0) > Date.now()

function adopt(connection: LoadedConnection, env: Record<string, string>): void {
    for (const key of [MICROSOFT_TOKEN_KEY, MICROSOFT_REFRESH_KEY, MICROSOFT_EXPIRES_KEY]) if (env[key]) connection.env[key] = env[key]
}

// Entra rotates the refresh token on every use, whatever the resource asked for: two refreshes of one
// lineage must never cross, and the new one is on disk before anyone uses what it gave.
async function refreshUnderLock<T>(connection: LoadedConnection, scope: string, use: (answer: TokenAnswer, accessToken: string, disk: Record<string, string>) => Promise<T>): Promise<T> {
    return withConnectionLock(connection.id, async () => {
        const path = connectionEnvPath(connection.id)
        const disk = await readEnvFile(path)
        const refreshToken = disk[MICROSOFT_REFRESH_KEY]
        if (!refreshToken) {
            recordCredentialRejected(connection.id)
            throw new MicrosoftAuthError('signedOut')
        }
        const posted = await postToken({ grant_type: 'refresh_token', refresh_token: refreshToken, scope })
        const accessToken = posted.status === 200 && typeof posted.answer.access_token === 'string' ? posted.answer.access_token : null
        if (posted.status !== null && accessToken) {
            const rotated = typeof posted.answer.refresh_token === 'string' && posted.answer.refresh_token ? posted.answer.refresh_token : refreshToken
            if (rotated !== refreshToken) {
                disk[MICROSOFT_REFRESH_KEY] = rotated
                await writeEnvFile(path, disk)
                adopt(connection, disk)
            }
            return use(posted.answer, accessToken, disk)
        }
        const error = posted.status !== null && typeof posted.answer.error === 'string' ? posted.answer.error : null
        if (posted.status !== null && posted.status < 500 && posted.status !== 429 && error && DEAD_GRANT_ERRORS.has(error)) {
            logger.error({ connection: connection.id, status: posted.status, error }, 'microsoft sign-in refused: the person has to sign in again')
            recordCredentialRejected(connection.id)
            throw new MicrosoftAuthError('signedOut')
        }
        logger.warn({ connection: connection.id, status: posted.status, error }, 'microsoft token refresh failed')
        throw new MicrosoftAuthError('unavailable')
    })
}

async function refreshCopilotToken(connection: LoadedConnection, rejectedToken: string | undefined): Promise<void> {
    const disk = await readEnvFile(connectionEnvPath(connection.id))
    const renewedMeanwhile = rejectedToken !== undefined ? !!disk[MICROSOFT_TOKEN_KEY] && disk[MICROSOFT_TOKEN_KEY] !== rejectedToken : isFresh(disk)
    if (renewedMeanwhile) return adopt(connection, disk)
    try {
        await refreshUnderLock(connection, MICROSOFT_COPILOT_SCOPES, async (answer, accessToken, latest) => {
            const next = { ...latest, [MICROSOFT_TOKEN_KEY]: accessToken, [MICROSOFT_EXPIRES_KEY]: String(expiryOf(answer, accessToken)) }
            await writeEnvFile(connectionEnvPath(connection.id), next)
            adopt(connection, next)
            forgetCredentialRejected(connection.id)
            lastFailedAt.delete(connection.id)
        })
    } catch (error) {
        if (!(error instanceof MicrosoftAuthError) || error.kind !== 'unavailable') throw error
        lastFailedAt.set(connection.id, Date.now())
        // Never a sign-out on a failure Microsoft may recover from: the token in hand serves while it lasts.
        adopt(connection, disk)
        if (rejectedToken === undefined && stillValid(disk)) return
        throw error
    }
}

// Makes sure `connection.env` holds a token worth sending; `rejectedToken` is one a turn was just refused
// with (401). Concurrent callers on one connection share a single refresh.
export async function ensureMicrosoftToken(connection: LoadedConnection, { rejectedToken }: { rejectedToken?: string } = {}): Promise<string> {
    const current = () => connection.env[MICROSOFT_TOKEN_KEY] ?? ''
    if (rejectedToken !== undefined && current() && current() !== rejectedToken) return current()
    if (rejectedToken === undefined) {
        if (isFresh(connection.env)) return current()
        const failedAt = lastFailedAt.get(connection.id)
        if (failedAt !== undefined && Date.now() - failedAt < FAILED_REFRESH_BACKOFF_MS && stillValid(connection.env)) return current()
    }
    const pending = inFlight.get(connection.id)
    if (pending) {
        await pending
        if (rejectedToken === undefined || current() !== rejectedToken) return current()
    }
    const task = refreshCopilotToken(connection, rejectedToken).finally(() => inFlight.delete(connection.id))
    inFlight.set(connection.id, task)
    await task
    return current()
}

// A token for another Microsoft resource (Power Platform), from the same sign-in. Never stored: only the
// rotated refresh token is.
export async function microsoftResourceToken(connection: LoadedConnection, scope: string): Promise<string> {
    return refreshUnderLock(connection, `${scope} offline_access`, async (_answer, accessToken) => accessToken)
}

export function forgetMicrosoftTokenState(connectionId: string): void {
    lastFailedAt.delete(connectionId)
}
