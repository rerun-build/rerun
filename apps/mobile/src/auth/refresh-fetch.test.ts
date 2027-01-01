import { refreshFetch } from '@/auth/refresh-fetch'
import { track } from '@/lib/analytics'

jest.mock('@/lib/analytics', () => ({ track: jest.fn() }))

const REFRESH = 'https://project.supabase.co/auth/v1/token?grant_type=refresh_token'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const asking = (url: string, answer: Response) => refreshFetch((async () => answer) as unknown as typeof fetch)(url)

describe('the answer to a session refresh', () => {
    beforeEach(() => jest.mocked(track).mockClear())

    it('is handed over as it came when it carries a session', async () => {
        const answer = await asking(REFRESH, json(200, { access_token: 'a', refresh_token: 'r' }))
        expect(await answer.json()).toEqual({ access_token: 'a', refresh_token: 'r' })
        expect(track).not.toHaveBeenCalled()
    })

    it.each([
        ['a revoked token', 400, { code: 400, error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token' }, 'refresh_token_not_found'],
        ['a banned account, as the newer API says it', 403, { code: 'user_banned', message: 'User is banned' }, 'user_banned'],
        ['a refusal of an older self-hosted Supabase', 400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' }, 'invalid_grant'],
    ])('is handed over when it refuses %s', async (_name, status, body, code) => {
        const answer = await asking(REFRESH, json(status, body))
        expect(answer.status).toBe(status)
        expect(await answer.json()).toEqual(body)
        expect(track).toHaveBeenCalledWith('session_refresh_failed', { outcome: 'refused', status, code })
    })

    it.each([
        ['a server error', () => json(500, { code: 500, error_code: 'unexpected_failure' })],
        ['a rate limit', () => json(429, { code: 429, error_code: 'over_request_rate_limit' })],
        ['two refreshes at once', () => json(409, { code: 409, error_code: 'conflict' })],
        ['a timeout', () => json(408, { error_code: 'request_timeout' })],
        ['a page', () => new Response('<html>blocked</html>', { status: 403 })],
        ['a 4xx that names no reason', () => json(401, { message: 'Invalid API key' })],
        ['nothing', () => json(200, {})],
    ])('is a failure to try again when it is %s', async (_name, answer) => {
        await expect(asking(REFRESH, answer())).rejects.toThrow('The session refresh answered')
    })

    it('is reported once per launch, without anything of the session', async () => {
        const unavailable = () => asking(REFRESH, json(502, { access_token: 'secret' })).catch(() => {})
        await unavailable()
        await unavailable()
        expect(jest.mocked(track).mock.calls).toEqual([['session_refresh_failed', { outcome: 'retried', status: 502, code: null }]])
    })

    it('leaves every other request alone', async () => {
        for (const url of ['https://project.supabase.co/auth/v1/token?grant_type=password', 'https://project.supabase.co/rest/v1/agents?select=id']) {
            const answer = json(500, {})
            expect(await asking(url, answer)).toBe(answer)
        }
        expect(track).not.toHaveBeenCalled()
    })
})
