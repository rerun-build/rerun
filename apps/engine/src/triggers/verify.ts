import { createHmac, timingSafeEqual } from 'node:crypto'
import type { TriggerFireInput, TriggerVerification } from '@rerun/contracts'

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
    try {
        const parsed: unknown = JSON.parse(raw)
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? { kind: 'json', data: parsed as Record<string, unknown> } : null
    } catch {
        return null
    }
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

export type TriggerCallCheck = { ok: true; fire: TriggerFireInput } | { ok: false; reason: 'missing-secret' | 'bad-signature' | 'bad-token' }

// `secretOf` reads a variable of the coworker's Vault. A variable that is gone refuses every call
// rather than letting them all through.
export function verifyTriggerCall(verification: TriggerVerification | null, fire: TriggerFireInput, secretOf: (name: string) => string | undefined): TriggerCallCheck {
    if (!verification) return { ok: true, fire }
    const secret = secretOf(verification.secret)
    if (!secret) return { ok: false, reason: 'missing-secret' }

    if (verification.mode === 'hmac') return signatureMatches(fire, secret, verification.header, verification.prefix) ? { ok: true, fire } : { ok: false, reason: 'bad-signature' }

    const fields = readBodyFields(fire)
    if (!fields || !tokenMatches(bodyToken(fields, verification.field), secret)) return { ok: false, reason: 'bad-token' }
    return { ok: true, fire: withoutField(fire, fields, verification.field) }
}
