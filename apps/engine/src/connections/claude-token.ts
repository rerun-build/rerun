import { CLAUDE_SIGN_IN_ENDS_KEY } from '@rerun/contracts'
import { connectionEnvPath } from '../config/paths.js'
import { readEnvFile, writeEnvFile } from '../lib/env-file.js'
import { logger } from '../lib/logger.js'
import { withRetry } from '../lib/retry.js'
import { forgetCredentialRejected, isCredentialRejected, isPlanEnded, recordCredentialRejected } from './credential-rejections.js'
import { withConnectionLock } from './lock.js'
import type { LoadedConnection } from './types.js'

const CLAUDE_OAUTH_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
const CLAUDE_OAUTH_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token'
const REFRESH_SKEW_MS = 5 * 60_000
// Anthropic revokes the old access token the moment it hands out a new one, and a running CLI holds
// the token it was spawned with until it exits, hours later for a long turn. So a refresh happens
// while no CLI is out on this connection, as soon as the 8 h token has lost an hour: a CLI that
// starts alone gets 7 h or more. Only the last minutes force one under a live run (RER-1188). A token
// handed out shorter than that window is still renewed at most once an hour while idle.
const IDLE_REFRESH_WINDOW_MS = 7 * 3_600_000
const IDLE_REFRESH_MIN_GAP_MS = 3_600_000
const IDLE_RETRY_BACKOFF_MS = 10 * 60_000
const NETWORK_RETRY_DELAYS_MS = [1_000, 4_000]
// A run waits on the refresh before it starts: an endpoint that never answers must not hold it for
// as long as the network stack lets a socket hang.
const REQUEST_TIMEOUT_MS = 10_000

const TOKEN_KEY = 'CLAUDE_CODE_OAUTH_TOKEN'
const REFRESH_KEY = 'CLAUDE_CODE_OAUTH_REFRESH_TOKEN'
const EXPIRES_KEY = 'CLAUDE_CODE_OAUTH_EXPIRES_AT'

const inFlight = new Map<string, Promise<void>>()
const leases = new Map<string, number>()
const lastFailedAt = new Map<string, number>()
const refreshedAt = new Map<string, number>()

function isTransient(status: number): boolean {
    return status === 429 || status >= 500
}

function postRefresh(refreshToken: string): Promise<Response> {
    return withRetry(
        () =>
            fetch(CLAUDE_OAUTH_TOKEN_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ grant_type: 'refresh_token', client_id: CLAUDE_OAUTH_CLIENT_ID, refresh_token: refreshToken }),
                redirect: 'error',
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
            }),
        { delaysMs: NETWORK_RETRY_DELAYS_MS, retryWhen: res => isTransient(res.status) },
    )
}

// The connection object is shared by every agent drawing on it, so writing into it is what makes the
// credential on file visible box-wide without a reload.
function adopt(connection: LoadedConnection, disk: Record<string, string>): void {
    for (const key of [TOKEN_KEY, REFRESH_KEY, EXPIRES_KEY, CLAUDE_SIGN_IN_ENDS_KEY]) {
        const value = disk[key]
        if (value === undefined) delete connection.env[key]
        else connection.env[key] = value
    }
}

// A run holds the connection it started with, even once someone signed in again: what Anthropic
// answers about the token that run knew says nothing of the one now on file, and must not replace it.
async function settleRefresh(connection: LoadedConnection, sentToken: string, settle: (disk: Record<string, string>) => void | Promise<void>): Promise<boolean> {
    return withConnectionLock(connection.id, async () => {
        const disk = await readEnvFile(connectionEnvPath(connection.id))
        const current = disk[REFRESH_KEY] === sentToken
        if (current) await settle(disk)
        else logger.info({ connection: connection.id }, 'claude token refresh ignored: the sign-in was replaced meanwhile')
        adopt(connection, disk)
        return current
    })
}

async function refresh(connection: LoadedConnection, refreshToken: string): Promise<void> {
    const res = await postRefresh(refreshToken)
    const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; error?: unknown; error_description?: unknown }
    const nextToken = data.access_token
    if (!res.ok || !nextToken) {
        // A 400/401 is a refresh token Anthropic no longer honours: every run on this connection now
        // fails with "OAuth access token has expired" until the user signs in again.
        const dead = res.status === 400 || res.status === 401
        logger[dead ? 'error' : 'warn']({ connection: connection.id, status: res.status, error: data.error, description: data.error_description, hasAccessToken: !!nextToken }, 'claude token refresh failed')
        if (dead && !(await settleRefresh(connection, refreshToken, () => recordCredentialRejected(connection.id, Date.now(), { renewalRefused: true })))) return
        lastFailedAt.set(connection.id, Date.now())
        return
    }
    logger.info({ connection: connection.id, hasNewRefreshToken: !!data.refresh_token, expiresIn: data.expires_in ?? null, signInEndsIn: data.refresh_token_expires_in ?? null }, 'claude token refresh response ok')

    const expiresAt = typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : undefined
    const announcedEnd = typeof data.refresh_token_expires_in === 'number' ? Date.now() + data.refresh_token_expires_in * 1000 : undefined

    const renewed = await settleRefresh(connection, refreshToken, async disk => {
        disk[TOKEN_KEY] = nextToken
        disk[REFRESH_KEY] = data.refresh_token ?? refreshToken
        if (expiresAt !== undefined) disk[EXPIRES_KEY] = String(expiresAt)
        else delete disk[EXPIRES_KEY]
        // A renewal never extends the sign-in: an end announced later than the known one is not news.
        if (announcedEnd !== undefined) disk[CLAUDE_SIGN_IN_ENDS_KEY] = String(Math.min(announcedEnd, Number(disk[CLAUDE_SIGN_IN_ENDS_KEY]) || Infinity))
        await writeEnvFile(connectionEnvPath(connection.id), disk)
    })
    if (!renewed) return

    // The sign-in of a plan that ended renews as well as any other: only a run tells that it is back.
    if (!isPlanEnded(connection.id)) forgetCredentialRejected(connection.id)
    lastFailedAt.delete(connection.id)
    refreshedAt.set(connection.id, Date.now())
    logger.info({ connection: connection.id, expiresAt }, 'claude token refreshed')
}

export async function ensureFreshClaudeToken(connection: LoadedConnection | null): Promise<void> {
    if (!connection) return
    const pending = inFlight.get(connection.id)
    if (pending) return pending

    const refreshToken = connection.env[REFRESH_KEY]
    const expiresAtRaw = connection.env[EXPIRES_KEY]
    if (!refreshToken || !expiresAtRaw) {
        logger.debug({ connection: connection.id, hasRefreshToken: !!refreshToken, hasExpiresAt: !!expiresAtRaw }, 'claude token: static, skipping refresh')
        return
    }

    const expiresAt = Number(expiresAtRaw)
    const msLeft = expiresAt - Date.now()
    if (!Number.isFinite(expiresAt) || msLeft > IDLE_REFRESH_WINDOW_MS) {
        logger.debug({ connection: connection.id, minutesLeft: Math.round(msLeft / 60_000) }, 'claude token: still valid')
        return
    }
    if (msLeft > REFRESH_SKEW_MS) {
        const leased = leases.get(connection.id) ?? 0
        const failedAt = lastFailedAt.get(connection.id)
        const backingOff = failedAt !== undefined && Date.now() - failedAt < IDLE_RETRY_BACKOFF_MS
        const recentlyRefreshed = Date.now() - (refreshedAt.get(connection.id) ?? 0) < IDLE_REFRESH_MIN_GAP_MS
        if (leased > 0 || backingOff || recentlyRefreshed) {
            logger.debug({ connection: connection.id, minutesLeft: Math.round(msLeft / 60_000), leased, backingOff, recentlyRefreshed }, 'claude token: refresh deferred')
            return
        }
    }

    logger.info({ connection: connection.id, minutesLeft: Math.round(msLeft / 60_000) }, 'claude token: refreshing')

    const task = refresh(connection, refreshToken)
        .catch(err => {
            lastFailedAt.set(connection.id, Date.now())
            logger.warn({ connection: connection.id, err: (err as Error).message }, 'claude token refresh skipped')
        })
        .finally(() => inFlight.delete(connection.id))
    inFlight.set(connection.id, task)
    return task
}

export function claudeTokenOf(connection: LoadedConnection | null): string | undefined {
    return connection?.env[TOKEN_KEY]
}

// Whether the token a CLI was spawned with has since been swapped for a new one or run out. Either
// way a 401 from that CLI says nothing about the connection itself. A lapse the engine could not
// make up for because the refresh token is dead is the one exception: that 401 is a real sign-out.
export function claudeTokenOutlived(connection: LoadedConnection | null, spawnToken: string | undefined): boolean {
    if (!connection || !spawnToken) return false
    if (connection.env[TOKEN_KEY] !== spawnToken) return true
    const expiresAt = Number(connection.env[EXPIRES_KEY])
    return Number.isFinite(expiresAt) && expiresAt <= Date.now() && !isCredentialRejected(connection.id)
}

// Held for as long as a CLI spawned on this connection may still be calling Anthropic with the
// token it was given. Giving back the last one is the idle moment a refresh waits for.
export function acquireClaudeLease(connection: LoadedConnection | null): () => void {
    if (!connection) return () => {}
    leases.set(connection.id, (leases.get(connection.id) ?? 0) + 1)
    let released = false
    return () => {
        if (released) return
        released = true
        const left = (leases.get(connection.id) ?? 1) - 1
        if (left > 0) {
            leases.set(connection.id, left)
            return
        }
        leases.delete(connection.id)
        void ensureFreshClaudeToken(connection)
    }
}
