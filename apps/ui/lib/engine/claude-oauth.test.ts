import { afterEach, describe, expect, it, vi } from 'vitest'

import { AppError } from '@/lib/i18n/action-error'

import { exchangeClaudeCode } from './claude-oauth'

function answer(body: unknown, status: number) {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetch)
    return fetch
}

afterEach(() => vi.unstubAllGlobals())

describe('exchangeClaudeCode', () => {
    it('hands back the tokens of a code Claude accepts', async () => {
        const fetch = answer({ access_token: 'sk-ant-oat01-access', refresh_token: 'refresh', expires_in: 3600 }, 200)
        const token = await exchangeClaudeCode('code#state', 'verifier', 'state')
        expect(token).toMatchObject({ accessToken: 'sk-ant-oat01-access', refreshToken: 'refresh', expiresAt: expect.any(Number) })
        expect(JSON.parse(fetch.mock.calls[0]![1].body)).toMatchObject({ code: 'code', state: 'state', code_verifier: 'verifier' })
    })

    // RER-2097: the first sign-ins end after 27 days, whatever longer end is announced.
    it.each([
        ['none is announced', {}, 27],
        ['a sooner one is announced', { refresh_token_expires_in: 10 * 86_400 }, 10],
        ['a later one is announced', { refresh_token_expires_in: 30 * 86_400 }, 27],
    ])('says when the sign-in ends: %s', async (_label, announced, days) => {
        vi.useFakeTimers({ now: 0, toFake: ['Date'] })
        answer({ access_token: 'sk-ant-oat01-access', refresh_token: 'refresh', expires_in: 3600, ...announced }, 200)
        expect((await exchangeClaudeCode('code#state', 'verifier', 'state')).signInEndsAt).toBe(days * 86_400_000)
        vi.useRealTimers()
    })

    it('names a code Claude refused, without its words, and keeps them in the logs (RER-683)', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        answer({ error: 'invalid_grant', error_description: "Invalid 'code' in request." }, 400)
        const refusal = await exchangeClaudeCode('secret-code#state', 'verifier', 'state').catch((err: unknown) => err)
        expect(refusal).toBeInstanceOf(AppError)
        expect(refusal).toMatchObject({ code: 'claudeCodeRefused' })
        expect((refusal as Error).message).not.toContain('invalid_grant')
        expect(warn).toHaveBeenCalledWith(expect.stringContaining("(400): Invalid 'code' in request."))
        expect(String(warn.mock.calls[0]![0])).not.toContain('secret-code')
        warn.mockRestore()
    })

    it.each([
        [{ error: 'invalid_request', error_description: 'Invalid request format' }, 400],
        [{ error: { type: 'rate_limit_error', message: 'Rate limited. Please try again later.' } }, 429],
    ])('keeps the status of any other refusal for the logs', async (body, status) => {
        answer(body, status)
        const refusal = await exchangeClaudeCode('code#state', 'verifier', 'state').catch((err: unknown) => err)
        expect(refusal).not.toBeInstanceOf(AppError)
        expect((refusal as Error).message).toContain(`Token exchange failed (${status})`)
    })

    it('refuses a code from another Claude tab before asking Claude', async () => {
        const fetch = answer({}, 200)
        await expect(exchangeClaudeCode('code#other', 'verifier', 'state')).rejects.toThrow('this code comes from another Claude tab')
        expect(fetch).not.toHaveBeenCalled()
    })
})
