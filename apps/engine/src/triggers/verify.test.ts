import { createHmac, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { TriggerFireInput, TriggerVerification } from '@rerun/contracts'
import { JWT_MAX_LIFETIME_SECONDS, verifyTriggerCall } from './verify.js'

const SECRET = 'whsec_subscribr'
const secrets: Record<string, string> = { SUBSCRIBR_SECRET: SECRET, BIGGO_OUTGOING_TOKEN: 'mm-token' }
const secretOf = (name: string) => secrets[name]

function fire(patch: Partial<TriggerFireInput> = {}): TriggerFireInput {
    return { token: 'tok', method: 'POST', query: '', contentType: 'application/json', body: '', bodyBytes: 0, headers: {}, ...patch }
}

const hmac: TriggerVerification = { mode: 'hmac', secret: 'SUBSCRIBR_SECRET', header: 'X-Subscribr-Signature', prefix: 'sha256=' }
const bodyToken: TriggerVerification = { mode: 'body-token', secret: 'BIGGO_OUTGOING_TOKEN', field: 'token' }

// Spacing and key order kept as sent: the signature covers these exact bytes, not a reparse of them.
const RAW = '{"event":"script.ready",  "id":"del_1","title":"Été"}'
const digest = createHmac('sha256', SECRET).update(RAW, 'utf8').digest()

describe('verifyTriggerCall', () => {
    it('lets every call through a trigger that verifies nothing', () => {
        const call = fire({ body: RAW })
        expect(verifyTriggerCall(null, call, secretOf)).toEqual({ ok: true, fire: call })
    })

    it('accepts the HMAC-SHA256 of the raw body, in hex or base64, whatever the case of the header and prefix', () => {
        for (const value of [`sha256=${digest.toString('hex')}`, `SHA256=${digest.toString('hex').toUpperCase()}`, `sha256=${digest.toString('base64')}`]) {
            expect(verifyTriggerCall(hmac, fire({ body: RAW, headers: { 'x-subscribr-signature': value } }), secretOf).ok, value).toBe(true)
        }
    })

    it('refuses a wrong signature, a missing one, a reformatted body and a missing prefix', () => {
        const good = `sha256=${digest.toString('hex')}`
        const cases: TriggerFireInput[] = [
            fire({ body: RAW, headers: { 'x-subscribr-signature': `sha256=${'0'.repeat(64)}` } }),
            fire({ body: RAW }),
            fire({ body: JSON.stringify(JSON.parse(RAW)), headers: { 'x-subscribr-signature': good } }),
            fire({ body: RAW, headers: { 'x-subscribr-signature': digest.toString('hex') } }),
            fire({ body: RAW, headers: { 'x-subscribr-signature': 'sha256=' } }),
        ]
        for (const call of cases) expect(verifyTriggerCall(hmac, call, secretOf)).toEqual({ ok: false, reason: 'bad-signature' })
    })

    it('refuses every call once the Vault variable is gone', () => {
        const call = fire({ body: RAW, headers: { 'x-subscribr-signature': `sha256=${digest.toString('hex')}` } })
        expect(verifyTriggerCall(hmac, call, () => undefined)).toEqual({ ok: false, reason: 'missing-secret' })
    })

    it('checks a token in a JSON body and takes it out of the payload', () => {
        const body = JSON.stringify({ token: 'mm-token', text: 'new order', user_name: 'ana' })
        const result = verifyTriggerCall(bodyToken, fire({ body, bodyBytes: body.length }), secretOf)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.fire.body).not.toContain('mm-token')
        expect(JSON.parse(result.fire.body)).toEqual({ text: 'new order', user_name: 'ana' })
        expect(result.fire.bodyBytes).toBe(Buffer.byteLength(result.fire.body))
    })

    it('checks a token in a form body and takes it out of the payload', () => {
        const body = 'token=mm-token&text=new+order&channel_name=sales'
        const result = verifyTriggerCall(bodyToken, fire({ body, contentType: 'application/x-www-form-urlencoded' }), secretOf)
        expect(result.ok).toBe(true)
        if (!result.ok) return
        expect(result.fire.body).toBe('text=new+order&channel_name=sales')
    })

    it('refuses a body without the token, with a wrong one, or that is not an object', () => {
        for (const body of [JSON.stringify({ text: 'x' }), JSON.stringify({ token: 'nope' }), JSON.stringify({ token: 42 }), '["mm-token"]', 'mm-token', '']) {
            expect(verifyTriggerCall(bodyToken, fire({ body }), secretOf), body).toEqual({ ok: false, reason: 'bad-token' })
        }
    })
})

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' })
const otherRsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pemOf = (key: KeyObject) => key.export({ type: 'spki', format: 'pem' }).toString()
const NOW = new Date('2026-12-28T12:00:00Z')
const nowSeconds = NOW.getTime() / 1000

const segment = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')

function jwt(claims: Record<string, unknown>, { alg = 'RS256', key = rsa.privateKey, header = {} }: { alg?: string; key?: KeyObject; header?: Record<string, unknown> } = {}): string {
    const signed = `${segment({ alg, typ: 'JWT', ...header })}.${segment(claims)}`
    const signature = alg === 'ES256' ? sign('sha256', Buffer.from(signed), { key, dsaEncoding: 'ieee-p1363' }) : sign('sha256', Buffer.from(signed), key)
    return `${signed}.${signature.toString('base64url')}`
}

const claims = (patch: Record<string, unknown> = {}) => ({ iss: 'n8n', aud: 'rerun', jti: 'op_1', exp: nowSeconds + 300, iat: nowSeconds, ...patch })
const jwtSecrets: Record<string, string> = { N8N_PUBLIC_KEY: pemOf(rsa.publicKey), EC_PUBLIC_KEY: pemOf(ec.publicKey) }
const jwtSecretOf = (name: string) => jwtSecrets[name]
const jwtMode = (patch: Partial<Extract<TriggerVerification, { mode: 'jwt' }>> = {}): TriggerVerification => ({ mode: 'jwt', secret: 'N8N_PUBLIC_KEY', header: 'Authorization', issuer: null, audience: null, ...patch })
const bearer = (token: string) => fire({ body: RAW, headers: { authorization: `Bearer ${token}` } })

describe('verifyTriggerCall with a JWT', () => {
    it('accepts an RS256 token and hands back its jti to claim, leaving the body as sent', () => {
        const call = bearer(jwt(claims()))
        expect(verifyTriggerCall(jwtMode({ issuer: 'n8n', audience: 'rerun' }), call, jwtSecretOf, NOW)).toEqual({ ok: true, fire: call, replayKey: 'jwt:op_1' })
    })

    it('accepts an ES256 token, an audience among several, and a token in a header of its own without Bearer', () => {
        const token = jwt(claims({ aud: ['other', 'rerun'] }), { alg: 'ES256', key: ec.privateKey })
        const call = fire({ body: RAW, headers: { 'x-operation-token': token } })
        expect(verifyTriggerCall(jwtMode({ secret: 'EC_PUBLIC_KEY', header: 'X-Operation-Token', audience: 'rerun' }), call, jwtSecretOf, NOW).ok).toBe(true)
    })

    it('reads a PEM whose line breaks were escaped, a bare base64 key, a JWK and a JWKS by kid', () => {
        const pem = pemOf(rsa.publicKey)
        const bare = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '')
        const jwk = rsa.publicKey.export({ format: 'jwk' })
        const jwks = JSON.stringify({ keys: [{ ...otherRsa.publicKey.export({ format: 'jwk' }), kid: 'old' }, { ...jwk, kid: 'current' }] })
        const token = jwt(claims(), { header: { kid: 'current' } })
        for (const value of [pem.replace(/\n/g, '\\n'), bare, JSON.stringify(jwk), jwks]) {
            expect(verifyTriggerCall(jwtMode(), bearer(token), () => value, NOW).ok, value.slice(0, 40)).toBe(true)
        }
        const unknownKid = jwt(claims(), { header: { kid: 'gone' } })
        expect(verifyTriggerCall(jwtMode(), bearer(unknownKid), () => jwks, NOW)).toEqual({ ok: false, reason: 'bad-jwt' })
    })

    it('refuses a token signed by another key, a tampered one, none, an HMAC one and a key of the wrong type', () => {
        const good = jwt(claims())
        const [header, , signature] = good.split('.')
        const tampered = `${header}.${segment(claims({ jti: 'op_2' }))}.${signature}`
        const unsigned = `${segment({ alg: 'none' })}.${segment(claims())}.`
        const hs256 = `${segment({ alg: 'HS256' })}.${segment(claims())}.${createHmac('sha256', pemOf(rsa.publicKey)).update('x').digest('base64url')}`
        for (const token of [jwt(claims(), { key: otherRsa.privateKey }), tampered, unsigned, hs256, 'not-a-jwt', '']) {
            expect(verifyTriggerCall(jwtMode(), bearer(token), jwtSecretOf, NOW), token.slice(0, 30)).toEqual({ ok: false, reason: 'bad-jwt' })
        }
        const es256WithRsaKey = jwt(claims(), { alg: 'ES256', key: ec.privateKey })
        expect(verifyTriggerCall(jwtMode(), bearer(es256WithRsaKey), jwtSecretOf, NOW)).toEqual({ ok: false, reason: 'bad-jwt' })
    })

    it('refuses an expired token, one without exp, one that lives too long and one not valid yet', () => {
        expect(verifyTriggerCall(jwtMode(), bearer(jwt(claims({ exp: nowSeconds - 60 }))), jwtSecretOf, NOW)).toEqual({ ok: false, reason: 'expired-jwt' })
        for (const patch of [{ exp: undefined }, { exp: nowSeconds + JWT_MAX_LIFETIME_SECONDS + 120 }, { nbf: nowSeconds + 120 }]) {
            expect(verifyTriggerCall(jwtMode(), bearer(jwt(claims(patch))), jwtSecretOf, NOW), JSON.stringify(patch)).toEqual({ ok: false, reason: 'bad-jwt' })
        }
        expect(verifyTriggerCall(jwtMode(), bearer(jwt(claims({ exp: nowSeconds - 10 }))), jwtSecretOf, NOW).ok).toBe(true)
    })

    it('refuses a token without jti, or from another issuer or audience than the trigger names', () => {
        for (const [patch, mode] of [
            [{ jti: undefined }, jwtMode()],
            [{ jti: '' }, jwtMode()],
            [{ iss: 'someone' }, jwtMode({ issuer: 'n8n' })],
            [{ aud: 'elsewhere' }, jwtMode({ audience: 'rerun' })],
        ] as const) {
            expect(verifyTriggerCall(mode, bearer(jwt(claims(patch))), jwtSecretOf, NOW), JSON.stringify(patch)).toEqual({ ok: false, reason: 'bad-jwt' })
        }
    })

    it('refuses every call once the variable holding the key is gone or holds no key, naming the key as the cause', () => {
        expect(verifyTriggerCall(jwtMode(), bearer(jwt(claims())), () => undefined, NOW)).toEqual({ ok: false, reason: 'missing-secret' })
        const flattenedPem = pemOf(rsa.publicKey).replace(/\n/g, ' ')
        for (const value of ['not a key', flattenedPem, '{}', JSON.stringify({ keys: [{ kty: 'RSA' }] })]) {
            expect(verifyTriggerCall(jwtMode(), bearer(jwt(claims())), () => value, NOW), value.slice(0, 40)).toEqual({ ok: false, reason: 'unreadable-key' })
        }
    })
})
