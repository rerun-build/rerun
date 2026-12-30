import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn() }))

const dnsMocks = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup: dnsMocks.lookup }))

const { authenticateEngineToken } = await import('@/app/api/_services/workspace-engine.service')
const { POST } = await import('./route')

const GRANT = { clientId: 'gh-id', refreshToken: 'rt' }

const ask = (body: unknown, token: string | null = 'box-key') =>
    POST(new Request('https://app.example/api/engines/mcp-refresh', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }))

function providerAnswers(body: unknown, status = 200) {
    const fetchMock = vi.fn(async () => Response.json(body, { status }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
}

// The window of the route counts per workspace: each test is one of its own.
let workspaceId = 0

describe('POST /api/engines/mcp-refresh', () => {
    beforeEach(() => {
        workspaceId += 1
        dnsMocks.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }])
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-secret')
        vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === 'box-key' ? { workspaceId } : null))
        vi.spyOn(console, 'warn').mockImplementation(() => {})
    })

    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('refuses a key of no machine, dialing nothing', async () => {
        const provider = providerAnswers({ access_token: 'fresh' })
        for (const res of [await ask(GRANT, null), await ask(GRANT, 'other')]) {
            expect(res.status).toBe(401)
            expect(res.headers.get('cache-control')).toBe('no-store')
        }
        expect(provider).not.toHaveBeenCalled()
    })

    it.each([
        ['a body that is not JSON', 'nope'],
        ['a null body', null],
        ['no refresh token', { clientId: 'gh-id' }],
        ['a client id in an array', { ...GRANT, clientId: ['gh-id'] }],
    ])('refuses %s', async (_name, body) => {
        const provider = providerAnswers({ access_token: 'fresh' })
        const res = await ask(body)
        expect(res.status).toBe(400)
        expect(res.headers.get('cache-control')).toBe('no-store')
        expect(provider).not.toHaveBeenCalled()
    })

    it.each(['someone-else', 'GH-ID', ' gh-id', ''])('refuses the client id %j, which is not one of ours', async clientId => {
        const provider = providerAnswers({ access_token: 'fresh' })
        expect((await ask({ ...GRANT, clientId })).status).toBe(403)
        expect(provider).not.toHaveBeenCalled()
    })

    it('answers the fresh token, never cached and without the secret, whatever endpoint the caller names', async () => {
        const provider = providerAnswers({ access_token: 'fresh', refresh_token: 'rt2', expires_in: 3600 })
        const res = await ask({ ...GRANT, tokenEndpoint: 'https://evil.example/token' })
        expect(res.status).toBe(200)
        expect(res.headers.get('cache-control')).toBe('no-store')
        const text = await res.text()
        expect(JSON.parse(text)).toMatchObject({ accessToken: 'fresh', refreshToken: 'rt2' })
        expect(text).not.toContain('gh-secret')
        const urls = provider.mock.calls.map(call => String((call as unknown[])[0]))
        expect(urls).toEqual(['https://github.com/login/oauth/access_token'])
    })

    it('tells a grant refused for good from a refresh that did not go through', async () => {
        providerAnswers({ error: 'invalid_grant' }, 400)
        expect((await ask(GRANT)).status).toBe(409)
        providerAnswers({}, 503)
        expect((await ask(GRANT)).status).toBe(502)
    })

    it('holds back a workspace that loops, and no other', async () => {
        const provider = providerAnswers({ access_token: 'fresh' })
        for (let call = 0; call < 60; call += 1) expect((await ask(GRANT)).status).toBe(200)
        const res = await ask(GRANT)
        expect(res.status).toBe(429)
        expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0)
        expect(res.headers.get('cache-control')).toBe('no-store')
        expect(provider).toHaveBeenCalledTimes(60)
        workspaceId += 1
        expect((await ask(GRANT)).status).toBe(200)
    })
})
