import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { TriggerFireInput, TriggerVerification } from '@rerun/contracts'
import { verifyTriggerCall } from './verify.js'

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
