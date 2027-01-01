import { createPublicKey, verify, type JsonWebKey, type KeyObject } from 'node:crypto'
import { DAY_MS } from '@rerun/contracts'
import { microsoftCall } from './client'
import { microsoftUrl } from './config'

// Proves a call to a coworker's webhook comes from Microsoft and is for that coworker's bot
// (https://learn.microsoft.com/azure/bot-service/rest-api/bot-framework-rest-connector-authentication).

const ISSUER = 'https://api.botframework.com'
const CHANNEL = 'msteams'
const CLOCK_SKEW_SECONDS = 5 * 60
const KEYS_TTL_MS = DAY_MS
// An unknown key asks for the list again, at most this often: a forged one must not have us call Microsoft
// at every request.
const RELOAD_PAUSE_MS = 5 * 60_000

type SigningKey = JsonWebKey & { kid?: string; endorsements?: string[] }

let keys: { list: SigningKey[]; loadedAt: number } | null = null

async function loadKeys(now: number): Promise<SigningKey[]> {
    const metadata = await microsoftCall<{ jwks_uri: string }>({ url: `${microsoftUrl('botLogin')}/v1/.well-known/openidconfiguration` })
    const { keys: list } = await microsoftCall<{ keys: SigningKey[] }>({ url: metadata.jwks_uri })
    keys = { list, loadedAt: now }
    return list
}

async function signingKey(kid: string, now: number): Promise<SigningKey | null> {
    const fresh = keys && now - keys.loadedAt < KEYS_TTL_MS ? keys.list : await loadKeys(now)
    const known = fresh.find(key => key.kid === kid)
    if (known || (keys && now - keys.loadedAt < RELOAD_PAUSE_MS)) return known ?? null
    return (await loadKeys(now)).find(key => key.kid === kid) ?? null
}

function decoded(part: string | undefined): Record<string, unknown> | null {
    try {
        const value: unknown = JSON.parse(Buffer.from(part ?? '', 'base64url').toString())
        return value && typeof value === 'object' ? (value as Record<string, unknown>) : null
    } catch {
        return null
    }
}

function publicKeyOf(key: SigningKey): KeyObject {
    return createPublicKey({ key, format: 'jwk' })
}

type BotCall = { authorization: string | null; botAppId: string; serviceUrl: string | undefined; now?: number }

export async function isFromMicrosoft({ authorization, botAppId, serviceUrl, now = Date.now() }: BotCall): Promise<boolean> {
    const token = /^Bearer (\S+)$/.exec(authorization ?? '')?.[1]
    const [head, body, signature] = token?.split('.') ?? []
    const header = decoded(head)
    const claims = decoded(body)
    if (!header || !claims || !signature || header.alg !== 'RS256' || typeof header.kid !== 'string') return false

    const seconds = now / 1000
    if (claims.iss !== ISSUER || claims.aud !== botAppId) return false
    if (typeof claims.exp !== 'number' || claims.exp < seconds - CLOCK_SKEW_SECONDS) return false
    if (typeof claims.nbf === 'number' && claims.nbf > seconds + CLOCK_SKEW_SECONDS) return false
    // The coworker answers at the address the call names, with its own token: it has to be the signed one.
    if (!serviceUrl || (claims.serviceurl ?? claims.serviceUrl) !== serviceUrl) return false

    const key = await signingKey(header.kid, now)
    if (!key?.endorsements?.includes(CHANNEL)) return false
    return verify('RSA-SHA256', Buffer.from(`${head}.${body}`), publicKeyOf(key), Buffer.from(signature, 'base64url'))
}

export function forgetSigningKeys(): void {
    keys = null
}
