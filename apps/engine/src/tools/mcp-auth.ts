import { mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { signTokenRequest, sleep, type TokenAuthMethod } from '@rerun/contracts'
import { HUB_ROUTES, hubLinked, hubRead } from '../runtime/hub-fetch.js'
import { isPathSegment, mcpDir, mcpPendingPath, mcpTokenPath } from '../config/paths.js'
import type { McpServer } from '../agents/types.js'
import { readSecretFile, writeSecretFile } from '../secrets/files.js'
import { SealedSecretError } from '../secrets/seal.js'
import { assertSecretsOpen } from '../secrets/keyring.js'
import { logger } from '../lib/logger.js'
import { vaultTokenSlot } from '../vault/token-slot.js'

const DEVICE_CLIENT_ID = 'hermes'
const DEVICE_SCOPE = 'openid email offline_access'
const REFRESH_SKEW_MS = 60_000

export type StoredToken = {
    accessToken: string
    refreshToken?: string
    expiresAt?: number
    scope?: string
    // Present for browser authorization-code tokens (UI-driven OAuth): the token
    // endpoint + client the engine must reuse to refresh, independent of the
    // device-code discovery path below. Absent for device-code tokens.
    tokenEndpoint?: string
    clientId?: string
    clientSecret?: string
    tokenAuthMethod?: TokenAuthMethod
    // Rerun owns this OAuth app: the hub refreshes the token.
    hubRefresh?: boolean
    // RFC 8707 resource indicator, sent again on every refresh: BrowserAct answers invalid_target without it.
    resource?: string
    obtainedAt: number
}

export type DeviceAuth = { deviceEndpoint: string; tokenEndpoint: string }

export type DeviceStart = { deviceCode: string; verificationUri: string; interval: number; expiresIn: number }

export type PendingDevice = { auth: DeviceAuth; start: DeviceStart; startedAt: number }

const trimSlash = (s: string) => s.replace(/(?<!\/)\/+$/, '')

export function isAuthError(message?: string): boolean {
    return /\b401\b|unauthor/i.test(message ?? '')
}

// A server dialed with a key the user gave is not asking for a sign-in when it answers 401: it is
// turning that key down, and only a new value will fix it. The key can sit in any field
// resolveServerSecrets fills in.
export function serverCarriesCredential(server: McpServer): boolean {
    const holdsPlaceholder = (value: string | undefined) => value?.includes('${') === true
    return Object.keys(server.headers).length > 0 || holdsPlaceholder(server.url) || holdsPlaceholder(server.command) || server.args.some(holdsPlaceholder)
}

export async function discoverDeviceAuth(mcpUrl: string): Promise<DeviceAuth> {
    const origin = new URL(mcpUrl).origin
    const res = await fetch(`${origin}/.well-known/oauth-protected-resource`)
    if (!res.ok) throw new Error(`no OAuth metadata at ${origin} (${res.status})`)
    const meta = (await res.json()) as {
        authorization_servers?: string[]
        higgsfield_auth_hints?: { options?: Array<{ flow?: string; authorization_server?: string }> }
    }
    const hinted = meta.higgsfield_auth_hints?.options?.find(o => o.flow === 'device_code')?.authorization_server
    const base = hinted ?? meta.authorization_servers?.find(s => s.includes('device'))
    if (!base) throw new Error('this MCP server does not advertise a device-code OAuth flow')
    return { deviceEndpoint: `${trimSlash(base)}/authorize`, tokenEndpoint: `${trimSlash(base)}/token` }
}

export async function startDeviceFlow(auth: DeviceAuth): Promise<DeviceStart> {
    const res = await fetch(auth.deviceEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: DEVICE_CLIENT_ID, scope: DEVICE_SCOPE }).toString(),
    })
    if (!res.ok) throw new Error(`device authorization request failed (${res.status})`)
    const data = (await res.json()) as { device_code: string; verification_uri: string; interval?: number; expires_in?: number }
    return { deviceCode: data.device_code, verificationUri: data.verification_uri, interval: data.interval ?? 5, expiresIn: data.expires_in ?? 900 }
}

function tokenFromResponse(data: Record<string, unknown>): StoredToken {
    const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : undefined
    return {
        accessToken: String(data.access_token),
        refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
        expiresAt: expiresIn ? Date.now() + expiresIn * 1000 : undefined,
        scope: typeof data.scope === 'string' ? data.scope : undefined,
        obtainedAt: Date.now(),
    }
}

export async function pollDeviceToken(auth: DeviceAuth, start: DeviceStart, opts: { maxWaitMs?: number; onPending?: () => void } = {}): Promise<StoredToken> {
    const hardDeadline = Date.now() + start.expiresIn * 1000
    const deadline = opts.maxWaitMs ? Math.min(hardDeadline, Date.now() + opts.maxWaitMs) : hardDeadline
    let interval = start.interval
    let sawPending = false
    while (Date.now() < deadline) {
        await sleep(interval * 1000)
        const res = await fetch(auth.tokenEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ device_code: start.deviceCode }),
        })
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
        if (data.access_token) return tokenFromResponse(data)
        const detail = String(data.detail ?? data.error ?? res.status)
        if (detail === 'authorization_pending') {
            sawPending = true
            opts.onPending?.()
            continue
        }
        if (detail === 'slow_down') {
            interval += 5
            continue
        }
        if (detail === 'expired_token') throw new Error('the sign-in link expired before it was used')
        throw new Error(`authorization failed: ${detail}`)
    }
    if (sawPending) throw new Error('still waiting for sign-in — finish opening the link, then try again')
    throw new Error('the sign-in link expired before it was used')
}

function logRefreshRefused(res: Response, data: Record<string, unknown>): void {
    logger.warn({ status: res.status, error: data.error, description: data.error_description }, 'mcp token refresh refused')
}

// A refresh either hands back a token, is refused by the provider for good (the grant was revoked,
// the refresh token expired: only a new sign-in helps), or did not go through (network, a 5xx), and
// the next call simply tries again. `unowned`: the hub does not refresh for this client.
type RefreshOutcome = { token: StoredToken } | { refused: true } | { unowned: true } | null

// GitHub turns a refresh down with a 200 whose body holds the error (RER-1167).
const refusedForGood = (res: Response, data: Record<string, unknown>): boolean => res.status === 400 || res.status === 401 || (res.ok && typeof data.error === 'string')

// Refresh an authorization-code token straight against its stored token endpoint
// (RFC 6749 form-encoded grant). Used for UI-driven OAuth, where the client id and
// endpoint are known up front and no device-code discovery is needed.
async function refreshWithEndpoint(token: StoredToken): Promise<RefreshOutcome> {
    if (!token.refreshToken || !token.tokenEndpoint) return null
    try {
        const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refreshToken })
        // Without the Accept, GitHub answers form-encoded.
        const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }
        signTokenRequest(body, headers, token)
        if (token.resource) body.set('resource', token.resource)
        const res = await fetch(token.tokenEndpoint, { method: 'POST', headers, body: body.toString() })
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
        if (data.access_token) {
            const next = tokenFromResponse(data)
            if (!next.refreshToken) next.refreshToken = token.refreshToken
            next.tokenEndpoint = token.tokenEndpoint
            next.clientId = token.clientId
            next.clientSecret = token.clientSecret
            next.tokenAuthMethod = token.tokenAuthMethod
            next.resource = token.resource
            return { token: next }
        }
        logRefreshRefused(res, data)
        if (refusedForGood(res, data)) return { refused: true }
    } catch (e) {
        logger.warn({ err: (e as Error).message }, 'mcp token refresh failed')
    }
    return null
}

// The hub answers 409 when the provider refused for good, 403 for a client that is not Rerun's, and 404
// when it predates the route.
async function refreshViaHub(token: StoredToken): Promise<RefreshOutcome> {
    if (!token.refreshToken || !token.clientId) return null
    try {
        const result = await hubRead(
            HUB_ROUTES.engineMcpRefresh,
            { method: 'POST', body: JSON.stringify({ clientId: token.clientId, refreshToken: token.refreshToken, resource: token.resource }) },
            { timeoutMs: 15_000 },
            async res => ({ status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> }),
        )
        if (!result) return null
        const { status, data } = result.value
        if (status === 200 && typeof data.accessToken === 'string') {
            return {
                token: {
                    accessToken: data.accessToken,
                    refreshToken: typeof data.refreshToken === 'string' ? data.refreshToken : token.refreshToken,
                    expiresAt: typeof data.expiresAt === 'number' ? data.expiresAt : undefined,
                    scope: typeof data.scope === 'string' ? data.scope : undefined,
                    tokenEndpoint: token.tokenEndpoint,
                    clientId: token.clientId,
                    hubRefresh: true,
                    tokenAuthMethod: token.tokenAuthMethod,
                    resource: token.resource,
                    obtainedAt: Date.now(),
                },
            }
        }
        logger.warn({ status }, 'mcp token refresh via hub refused')
        if (status === 409) return { refused: true }
        if (status === 403 || status === 404) return { unowned: true }
    } catch (e) {
        logger.warn({ err: (e as Error).message }, 'mcp token refresh via hub failed')
    }
    return null
}

// A token of an OAuth app Rerun owns may lack its marker: signed in before it existed, or stored by an
// engine that did not know it. The provider then refuses the refresh for want of the current secret, so
// the hub, which holds it, has its say before the account is called dead.
async function refreshDirectOrViaHub(token: StoredToken): Promise<RefreshOutcome> {
    const direct = await refreshWithEndpoint(token)
    if (!direct || !('refused' in direct) || !token.clientId || !hubLinked()) return direct
    const viaHub = await refreshViaHub(token)
    return viaHub && 'unowned' in viaHub ? direct : viaHub
}

async function refreshToken(auth: DeviceAuth, token: StoredToken): Promise<RefreshOutcome> {
    if (!token.refreshToken) return null
    try {
        const res = await fetch(auth.tokenEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({ grant_type: 'refresh_token', client_id: DEVICE_CLIENT_ID, refresh_token: token.refreshToken }),
        })
        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
        if (data.access_token) {
            const next = tokenFromResponse(data)
            if (!next.refreshToken) next.refreshToken = token.refreshToken
            return { token: next }
        }
        logRefreshRefused(res, data)
        if (refusedForGood(res, data)) return { refused: true }
    } catch (e) {
        logger.warn({ err: (e as Error).message }, 'mcp token refresh failed')
    }
    return null
}

// An unreadable file is a sign-in to make again, but a sealed one that cannot be opened yet is not:
// read as missing, the token would be dropped and the account asked to sign in for nothing.
async function readJsonSecret<T>(path: string): Promise<T | null> {
    try {
        const text = await readSecretFile(path)
        return text === null ? null : (JSON.parse(text) as T)
    } catch (err) {
        if (err instanceof SealedSecretError) throw err
        return null
    }
}

// Tokens are the agent's credentials: the folder and its files are readable by the engine's uid only.
export async function saveToken(agentId: string, name: string, token: StoredToken): Promise<void> {
    await mkdir(mcpDir(agentId), { recursive: true, mode: 0o700 })
    await writeSecretFile(mcpTokenPath(agentId, name), JSON.stringify(token, null, 4))
}

// A legacy server name that could never have been saved under has nothing stored: the read paths
// answer that instead of throwing, so the agent carrying it keeps running and the name stays removable.
export async function loadToken(agentId: string, name: string): Promise<StoredToken | null> {
    if (!isPathSegment(name)) return null
    assertSecretsOpen()
    return readJsonSecret<StoredToken>(mcpTokenPath(agentId, name))
}

export async function clearToken(agentId: string, name: string): Promise<void> {
    if (!isPathSegment(name)) return
    const path = mcpTokenPath(agentId, name)
    if (existsSync(path)) await rm(path)
}

export async function savePending(agentId: string, name: string, pending: PendingDevice): Promise<void> {
    await mkdir(mcpDir(agentId), { recursive: true, mode: 0o700 })
    await writeSecretFile(mcpPendingPath(agentId, name), JSON.stringify(pending, null, 4))
}

export async function loadPending(agentId: string, name: string): Promise<PendingDevice | null> {
    if (!isPathSegment(name)) return null
    return readJsonSecret<PendingDevice>(mcpPendingPath(agentId, name))
}

export async function clearPending(agentId: string, name: string): Promise<void> {
    if (!isPathSegment(name)) return
    const path = mcpPendingPath(agentId, name)
    if (existsSync(path)) await rm(path)
}

// Where a server's token lives: the coworker's own `mcp/` folder, or the Vault item it came from.
// `key` names the refresh lineage, so every coworker drawing on one item shares a single one.
export type TokenSlot = {
    key: string
    load: () => Promise<StoredToken | null>
    save: (token: StoredToken) => Promise<void>
    // Told when the provider refused the refresh for good: the account needs a new sign-in.
    refused?: () => Promise<void>
    // Told when the hub refreshed the token: an account an older engine called dead works again.
    restored?: () => Promise<void>
}

function agentTokenSlot(agentId: string, name: string): TokenSlot {
    return { key: `agent:${agentId}/${name}`, load: () => loadToken(agentId, name), save: token => saveToken(agentId, name, token) }
}

export function tokenSlotFor(agentId: string, server: McpServer & { vaultItemId?: string }): TokenSlot {
    if (server.vaultItemId) return vaultTokenSlot(server.vaultItemId, server.name)
    return agentTokenSlot(agentId, server.name)
}

// Keyed per lineage (a coworker's server, or a Vault item's), and held across the read of the token
// file too: two runs starting together would otherwise both refresh with the same refresh token, and
// a provider that rotates them (Affonso) answers the reuse by revoking the whole grant.
const inFlight = new Map<string, { task: Promise<string | null>; forced: boolean }>()

// `refused` is a bearer the server just turned down. A read already out could hand that same bearer
// back, so a refused one waits for it and then looks again, which refreshes at most once.
function ensureAccessToken(slot: TokenSlot, server: McpServer, refused?: string): Promise<string | null> {
    const pending = inFlight.get(slot.key)
    if (pending && (refused === undefined || pending.forced)) return pending.task
    const load = () => loadFreshAccessToken(slot, server, refused)
    const task: Promise<string | null> = (pending ? pending.task.catch(() => null).then(load) : load()).finally(() => {
        if (inFlight.get(slot.key)?.task === task) inFlight.delete(slot.key)
    })
    inFlight.set(slot.key, { task, forced: refused !== undefined })
    return task
}

async function loadFreshAccessToken(slot: TokenSlot, server: McpServer, refused?: string): Promise<string | null> {
    const stored = await slot.load()
    if (!stored) return null
    // Another run refreshed it since: the one it saved is the answer.
    if (refused !== undefined && stored.accessToken !== refused) return stored.accessToken
    const pastExpiry = stored.expiresAt !== undefined && stored.expiresAt - Date.now() < REFRESH_SKEW_MS
    if (refused === undefined && !pastExpiry) return stored.accessToken
    try {
        const outcome = stored.hubRefresh
            ? await refreshViaHub(stored)
            : stored.tokenEndpoint
              ? await refreshDirectOrViaHub(stored)
              : server.url
                ? await refreshToken(await discoverDeviceAuth(server.url), stored)
                : null
        // A sign-in made while the refresh was out (a reconnect) wrote a new lineage: the outcome of
        // the old one is stale, and saving it or calling the account dead would undo the reconnect.
        const latest = await slot.load()
        if (latest && (latest.accessToken !== stored.accessToken || latest.refreshToken !== stored.refreshToken)) return latest.accessToken
        if (outcome && 'token' in outcome) {
            await slot.save(outcome.token)
            if (outcome.token.hubRefresh) await slot.restored?.()
            return outcome.token.accessToken
        }
        // An expired token with nothing to refresh it with is as dead as a refused one. A 401 alone
        // proves nothing of the kind: it may not even be about the bearer.
        if ((outcome && 'refused' in outcome) || (!stored.refreshToken && pastExpiry)) await slot.refused?.()
    } catch (e) {
        logger.warn({ server: server.name, err: (e as Error).message }, 'mcp token refresh skipped')
    }
    return stored.accessToken
}

// The bearer to dial a server with at this moment, read again on every dial and call of a run, so a
// run that outlives its token never sends the one it started with (RER-1131). A server that carries
// its own Authorization header has none: that header wins over the bearer in `withAuth`.
export async function currentBearer(agentId: string, server: McpServer & { vaultItemId?: string }, refused?: string): Promise<string | null> {
    if (!server.url || Object.keys(server.headers).some(name => name.toLowerCase() === 'authorization')) return null
    return ensureAccessToken(tokenSlotFor(agentId, server), server, refused)
}

export async function withAuth(agentId: string, server: McpServer & { vaultItemId?: string }): Promise<McpServer> {
    if (!server.url) return server
    const token = await ensureAccessToken(tokenSlotFor(agentId, server), server)
    if (!token) return server
    return { ...server, headers: { Authorization: `Bearer ${token}`, ...server.headers } }
}

export async function deviceLogin(agentId: string, server: McpServer, onPrompt: (start: DeviceStart) => void): Promise<StoredToken> {
    if (!server.url) throw new Error(`server "${server.name}" is stdio-based and does not use OAuth`)
    const auth = await discoverDeviceAuth(server.url)
    const start = await startDeviceFlow(auth)
    onPrompt(start)
    const token = await pollDeviceToken(auth, start, { onPending: () => {} })
    await saveToken(agentId, server.name, token)
    return token
}
