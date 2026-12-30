// Refreshes, on the hub, the token of an OAuth app Rerun owns: a managed provider, or a pre-registered
// MCP client. The engine names the client, the hub knows its endpoint and its secret.
//
// Server-only. Import from route handlers.

import { managedProviders } from '@/lib/managed/registry'
import { PRE_REGISTERED_CLIENTS, type ExchangedToken } from '@/lib/mcp-oauth'
import { fetchPublic } from '@/lib/net/public-fetch'
import { signTokenRequest, type TokenAuthMethod } from '@rerun/contracts'

type RerunRefreshClient = { tokenEndpoint: string; clientSecret: string; tokenAuthMethod?: TokenAuthMethod }

// The endpoint comes from Rerun's own configuration, never from the caller. Null when Rerun owns no
// such client.
function resolveRerunRefreshClient(clientId: string): RerunRefreshClient | null {
    for (const provider of managedProviders()) {
        if (process.env[provider.oauth.clientIdEnv] !== clientId) continue
        const clientSecret = process.env[provider.oauth.clientSecretEnv]
        return clientSecret ? { tokenEndpoint: provider.oauth.tokenEndpoint, clientSecret, tokenAuthMethod: provider.oauth.tokenAuthMethod } : null
    }
    for (const entry of PRE_REGISTERED_CLIENTS) {
        if (!entry.refreshEndpoint || !entry.clientSecretEnv || process.env[entry.clientIdEnv] !== clientId) continue
        const clientSecret = process.env[entry.clientSecretEnv]
        return clientSecret ? { tokenEndpoint: entry.refreshEndpoint, clientSecret } : null
    }
    return null
}

// The provider turned Rerun's own app down (a secret being rotated, a wrong one on the hub), which says
// nothing of the person's grant. `incorrect_client_credentials` is GitHub's.
const APP_REFUSED = new Set(['invalid_client', 'unauthorized_client', 'incorrect_client_credentials'])

// GitHub turns a refresh down with a 200 whose body holds the error (RER-1167).
function refusedForGood(res: Response, error: unknown): boolean {
    if (typeof error === 'string' && APP_REFUSED.has(error)) return false
    return res.status === 400 || res.status === 401 || (res.ok && typeof error === 'string')
}

// `refused`: the provider turned the refresh down for good, only a new sign-in helps; false, it did not
// go through and the next call tries again. Null: Rerun owns no such client.
type RerunRefreshOutcome = { ok: true; token: ExchangedToken } | { ok: false; refused: boolean } | null

export async function rerunClientRefresh(clientId: string, refreshToken: string, resource?: string): Promise<RerunRefreshOutcome> {
    const client = resolveRerunRefreshClient(clientId)
    if (!client) return null
    try {
        const body = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: refreshToken })
        const headers: Record<string, string> = { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }
        signTokenRequest(body, headers, { clientId, clientSecret: client.clientSecret, tokenAuthMethod: client.tokenAuthMethod })
        if (resource) body.set('resource', resource)
        const res = await fetchPublic(client.tokenEndpoint, { method: 'POST', headers, body: body.toString() })
        const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; error?: string }
        if (typeof data.access_token === 'string') {
            return {
                ok: true,
                token: {
                    accessToken: data.access_token,
                    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : undefined,
                    expiresAt: typeof data.expires_in === 'number' ? Date.now() + data.expires_in * 1000 : undefined,
                    scope: typeof data.scope === 'string' ? data.scope : undefined,
                },
            }
        }
        console.warn('[oauth] token refresh refused', new URL(client.tokenEndpoint).host, res.status, data.error)
        return { ok: false, refused: refusedForGood(res, data.error) }
    } catch (err) {
        console.warn('[oauth] token refresh failed', new URL(client.tokenEndpoint).host, err instanceof Error ? err.message : err)
        return { ok: false, refused: false }
    }
}
