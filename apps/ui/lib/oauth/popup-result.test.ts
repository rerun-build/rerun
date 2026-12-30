import { describe, expect, it } from 'vitest'
import { ApiError } from '@/lib/api-error'
import { AppError, refusal } from '@/lib/i18n/action-error'
import { connected, refused } from '@/test/sign-in-page'
import { oauthPopupResponse, scriptSafeJson, signInRefusalOf } from './popup-result'

describe('scriptSafeJson', () => {
    it('cannot close the script block it is printed into', () => {
        const json = scriptSafeJson({ error: '</script><script>alert(1)</script>\u2028' })
        expect(json).not.toContain('<')
        expect(json).not.toContain('>')
        expect(json).not.toContain('\u2028')
        expect(JSON.parse(json)).toEqual({ error: '</script><script>alert(1)</script>\u2028' })
    })
})

describe('signInRefusalOf', () => {
    it('keeps the code of a refusal, thrown with a status or not', () => {
        const expected = refusal('signInForAnotherServer')
        expect(signInRefusalOf(new AppError('signInForAnotherServer'))).toEqual(expected)
        expect(signInRefusalOf(new ApiError(409, expected))).toEqual(expected)
        expect(signInRefusalOf(new ApiError(409, 'Try later'))).toMatchObject({ error: 'Try later', code: undefined })
    })
})

describe('oauthPopupResponse', () => {
    const injected = `</script><img src=x onerror=alert(1)>`

    it('escapes the outcome and the message for the script they are printed into', async () => {
        const body = await oauthPopupResponse({ channel: 'mcp-oauth', message: { type: 'mcp-oauth-error', error: injected }, outcome: { state: 'failed', reason: injected } }).text()
        expect(body).not.toContain('<img')
        expect(body.match(/\\u003c\/script\\u003e\\u003cimg/g)).toHaveLength(2)
        expect(body.match(/<\/script>/g)).toHaveLength(1)
    })

    it('only runs the script it was born with', async () => {
        const res = oauthPopupResponse({ channel: 'managed-oauth', message: { type: 'managed-oauth-success' }, outcome: { state: 'connected' } })
        const body = await res.text()
        const nonce = res.headers.get('content-security-policy')?.match(/script-src 'nonce-([^']+)'/)?.[1]
        expect(nonce).toBeTruthy()
        expect(body).toContain(`<script nonce="${nonce}">`)
        expect(body).toContain(`<style nonce="${nonce}">`)
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
        expect(res.headers.get('x-content-type-options')).toBe('nosniff')
        expect(res.headers.get('referrer-policy')).toBe('no-referrer')
        expect(res.headers.get('cache-control')).toBe('no-store')
        expect(res.headers.get('content-type')).toBe('text/html; charset=utf-8')
    })

    it('draws a fresh nonce for every page', () => {
        const nonceOf = (res: Response) => res.headers.get('content-security-policy')?.match(/nonce-([^']+)/)?.[1]
        const page = () => oauthPopupResponse({ channel: 'c', message: {}, outcome: { state: 'connected' } })
        expect(nonceOf(page())).not.toBe(nonceOf(page()))
    })

    it('posts the message on the channel it was given', async () => {
        const body = await oauthPopupResponse({ channel: 'composio-oauth', message: { type: 'composio-oauth-success', accountLabel: 'me@acme.test' }, outcome: { state: 'connected', account: 'me@acme.test' } }).text()
        expect(body).toContain(`new BroadcastChannel("composio-oauth")`)
        expect(body).toContain(`var msg = {"type":"composio-oauth-success","accountLabel":"me@acme.test"}`)
    })

    it('hands the outcome to the window without putting the account or the reason in its address', async () => {
        const success = await oauthPopupResponse({ channel: 'c', message: {}, outcome: { state: 'connected', account: 'me@acme.test' } }).text()
        expect(success).toContain(connected('me@acme.test'))
        expect(success).toContain('window.location.replace("/app-sign-in?result=connected")')

        const refusal = await oauthPopupResponse({ channel: 'c', message: {}, outcome: { state: 'failed', reason: 'access_denied' } }).text()
        expect(refusal).toContain(refused('access_denied'))
        expect(refusal).toContain('window.location.replace("/app-sign-in?result=failed")')
    })
})
