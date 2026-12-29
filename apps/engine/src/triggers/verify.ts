import { createHmac, createPublicKey, timingSafeEqual, verify as verifySignature, type JsonWebKey, type KeyObject } from 'node:crypto'
import { isRecord, type TriggerFireInput, type TriggerVerification } from '@rerun/contracts'
import { parseJsonOr } from '../lib/json.js'

export function tokenMatches(given: string, expected: string): boolean {
    const a = Buffer.from(given, 'utf8')
    const b = Buffer.from(expected, 'utf8')
    return a.length === b.length && timingSafeEqual(a, b)
}

export function headerOf(fire: TriggerFireInput, name: string): string {
    return (fire.headers[name.toLowerCase()] ?? '').trim()
}

// Senders differ on the encoding of the same digest (GitHub and Linear send hex, Shopify base64), so
// both are accepted: neither can be produced without the secret.
function signatureMatches(fire: TriggerFireInput, secret: string, header: string, prefix: string): boolean {
    const given = headerOf(fire, header)
    if (!given.toLowerCase().startsWith(prefix.toLowerCase())) return false
    const signature = given.slice(prefix.length).trim()
    if (!signature) return false
    const digest = createHmac('sha256', secret).update(fire.body, 'utf8').digest()
    return tokenMatches(signature.toLowerCase(), digest.toString('hex')) || tokenMatches(signature, digest.toString('base64'))
}

type BodyFields = { kind: 'json'; data: Record<string, unknown> } | { kind: 'form'; data: URLSearchParams }

// Mattermost, like most senders of a shared token, posts either JSON or a form, depending on a setting.
function readBodyFields(fire: TriggerFireInput): BodyFields | null {
    const raw = fire.body.trim()
    if (!raw) return null
    if (fire.contentType.includes('x-www-form-urlencoded')) return { kind: 'form', data: new URLSearchParams(raw) }
    const parsed = parseJsonOr(raw, null)
    return isRecord(parsed) ? { kind: 'json', data: parsed } : null
}

function bodyToken(fields: BodyFields, field: string): string {
    const value = fields.kind === 'json' ? fields.data[field] : fields.data.get(field)
    return typeof value === 'string' ? value : ''
}

// The token is a credential: once checked it leaves the payload, so neither the screening, the prompt,
// the transcript nor a tool ever sees it.
function withoutField(fire: TriggerFireInput, fields: BodyFields, field: string): TriggerFireInput {
    let body: string
    if (fields.kind === 'json') {
        const rest = { ...fields.data }
        delete rest[field]
        body = JSON.stringify(rest)
    } else {
        fields.data.delete(field)
        body = fields.data.toString()
    }
    return { ...fire, body, bodyBytes: Buffer.byteLength(body, 'utf8') }
}

// A token must expire within this window, so the `jti` it carries is remembered for longer than the
// token can be used (deliveries are kept 7 days).
export const JWT_MAX_LIFETIME_SECONDS = 60 * 60
const JWT_CLOCK_SKEW_SECONDS = 30
const MAX_JTI_LENGTH = 180

type JwtVerification = Extract<TriggerVerification, { mode: 'jwt' }>
type JwtAlgorithm = 'RS256' | 'ES256'

// What the owner pastes in the Vault: a PEM (its line breaks often escaped by the copy), the bare
// base64 of the key, a JWK, or the JWKS of the sender, read by the token's `kid`. Nothing is fetched.
// `null` when no key at all could be read, so the owner's mistake is told apart from a forged token.
function publicKeysOf(value: string, kid: string | undefined): KeyObject[] | null {
    const raw = value.trim()
    if (raw.startsWith('{')) {
        const parsed = parseJsonOr(raw, null)
        if (!isRecord(parsed)) return null
        const jwks = Array.isArray(parsed.keys) ? parsed.keys.filter(isRecord) : [parsed]
        const readable = jwks.flatMap(jwk => {
            try {
                return [{ kid: jwk.kid, key: createPublicKey({ key: jwk as JsonWebKey, format: 'jwk' }) }]
            } catch {
                return []
            }
        })
        if (readable.length === 0) return null
        const chosen = kid !== undefined && jwks.length > 1 ? readable.filter(entry => entry.kid === kid) : readable
        return chosen.map(entry => entry.key)
    }
    const unescaped = raw.replace(/\\n/g, '\n')
    const pem = unescaped.includes('-----BEGIN') ? unescaped : `-----BEGIN PUBLIC KEY-----\n${unescaped.replace(/\s+/g, '')}\n-----END PUBLIC KEY-----`
    try {
        return [createPublicKey(pem)]
    } catch {
        return null
    }
}

function keyFits(key: KeyObject, algorithm: JwtAlgorithm): boolean {
    if (algorithm === 'RS256') return key.asymmetricKeyType === 'rsa'
    return key.asymmetricKeyType === 'ec' && key.asymmetricKeyDetails?.namedCurve === 'prime256v1'
}

function decodeSegment(segment: string): Record<string, unknown> | null {
    const parsed = parseJsonOr(Buffer.from(segment, 'base64url').toString('utf8'), null)
    return isRecord(parsed) ? parsed : null
}

type JwtCheck = { ok: true; jti: string } | { ok: false; reason: 'bad-jwt' | 'expired-jwt' | 'unreadable-key' }

// The algorithm comes from the token, but only RS256 and ES256 are taken, and only with a key of
// their own type: a token cannot pick `none`, nor an HMAC keyed with the public key.
function checkJwt(fire: TriggerFireInput, verification: JwtVerification, keyValue: string, nowSeconds: number): JwtCheck {
    const token = headerOf(fire, verification.header).replace(/^bearer\s+/i, '')
    const parts = token.split('.')
    if (parts.length !== 3 || parts.some(part => !part)) return { ok: false, reason: 'bad-jwt' }
    const [encodedHeader, encodedPayload, encodedSignature] = parts
    const header = decodeSegment(encodedHeader)
    const claims = decodeSegment(encodedPayload)
    if (!header || !claims || header.crit !== undefined) return { ok: false, reason: 'bad-jwt' }
    const algorithm = header.alg
    if (algorithm !== 'RS256' && algorithm !== 'ES256') return { ok: false, reason: 'bad-jwt' }

    const kid = typeof header.kid === 'string' ? header.kid : undefined
    const signed = Buffer.from(`${encodedHeader}.${encodedPayload}`, 'utf8')
    const signature = Buffer.from(encodedSignature, 'base64url')
    const keys = publicKeysOf(keyValue, kid)
    if (!keys) return { ok: false, reason: 'unreadable-key' }
    const signedByKey = keys.some(key => {
        if (!keyFits(key, algorithm)) return false
        try {
            return verifySignature('sha256', signed, algorithm === 'ES256' ? { key, dsaEncoding: 'ieee-p1363' } : key, signature)
        } catch {
            return false
        }
    })
    if (!signedByKey) return { ok: false, reason: 'bad-jwt' }

    const { exp, nbf, iss, aud, jti } = claims
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return { ok: false, reason: 'bad-jwt' }
    if (exp + JWT_CLOCK_SKEW_SECONDS < nowSeconds) return { ok: false, reason: 'expired-jwt' }
    if (exp - nowSeconds > JWT_MAX_LIFETIME_SECONDS + JWT_CLOCK_SKEW_SECONDS) return { ok: false, reason: 'bad-jwt' }
    if (nbf !== undefined && (typeof nbf !== 'number' || nbf - JWT_CLOCK_SKEW_SECONDS > nowSeconds)) return { ok: false, reason: 'bad-jwt' }
    if (verification.issuer && iss !== verification.issuer) return { ok: false, reason: 'bad-jwt' }
    if (verification.audience && !(aud === verification.audience || (Array.isArray(aud) && aud.includes(verification.audience)))) return { ok: false, reason: 'bad-jwt' }
    if (typeof jti !== 'string' || !jti || jti.length > MAX_JTI_LENGTH) return { ok: false, reason: 'bad-jwt' }
    return { ok: true, jti }
}

type TriggerCallReason = 'missing-secret' | 'bad-signature' | 'bad-token' | Extract<JwtCheck, { ok: false }>['reason']
// `replayKey` names what may be used once (a JWT's `jti`): the route claims it before anything runs.
export type TriggerCallCheck = { ok: true; fire: TriggerFireInput; replayKey?: string } | { ok: false; reason: TriggerCallReason }

// `secretOf` reads a variable of the coworker's Vault. A variable that is gone refuses every call
// rather than letting them all through.
export function verifyTriggerCall(verification: TriggerVerification | null, fire: TriggerFireInput, secretOf: (name: string) => string | undefined, now: Date = new Date()): TriggerCallCheck {
    if (!verification) return { ok: true, fire }
    const secret = secretOf(verification.secret)
    if (!secret) return { ok: false, reason: 'missing-secret' }

    if (verification.mode === 'hmac') return signatureMatches(fire, secret, verification.header, verification.prefix) ? { ok: true, fire } : { ok: false, reason: 'bad-signature' }

    if (verification.mode === 'jwt') {
        const jwt = checkJwt(fire, verification, secret, Math.floor(now.getTime() / 1000))
        return jwt.ok ? { ok: true, fire, replayKey: `jwt:${jwt.jti}` } : jwt
    }

    const fields = readBodyFields(fire)
    if (!fields || !tokenMatches(bodyToken(fields, verification.field), secret)) return { ok: false, reason: 'bad-token' }
    return { ok: true, fire: withoutField(fire, fields, verification.field) }
}
