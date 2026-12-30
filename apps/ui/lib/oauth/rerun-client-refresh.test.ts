import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rerunClientRefresh } from './rerun-client-refresh'

const dnsMocks = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup: dnsMocks.lookup }))

beforeEach(() => {
    dnsMocks.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }])
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('rerunClientRefresh', () => {
    it('refreshes a managed client with the secret the hub keeps, and returns the fresh token', async () => {
        vi.stubEnv('RERUN_X_CLIENT_ID', 'x-id')
        vi.stubEnv('RERUN_X_CLIENT_SECRET', 'x-secret')
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'fresh', refresh_token: 'rt2', expires_in: 3600, scope: 'tweet.read' }))
        vi.stubGlobal('fetch', fetchMock)
        const outcome = await rerunClientRefresh('x-id', 'rt')
        expect(outcome).toEqual({ ok: true, token: { accessToken: 'fresh', refreshToken: 'rt2', expiresAt: expect.any(Number), scope: 'tweet.read' } })
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toContain('/oauth2/token')
        const headers = init.headers as Record<string, string>
        expect(headers.Authorization).toBe(`Basic ${Buffer.from('x-id:x-secret').toString('base64')}`)
        expect(new URLSearchParams(init.body as string).get('grant_type')).toBe('refresh_token')
    })

    it('refreshes a pre-registered client at its own token endpoint, with the secret in the body', async () => {
        vi.stubEnv('RERUN_DROPBOX_MCP_CLIENT_ID', 'dropbox-key')
        vi.stubEnv('RERUN_DROPBOX_MCP_CLIENT_SECRET', 'dropbox-secret')
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'fresh' }))
        vi.stubGlobal('fetch', fetchMock)
        const outcome = await rerunClientRefresh('dropbox-key', 'rt')
        expect(outcome).toEqual({ ok: true, token: { accessToken: 'fresh', refreshToken: undefined, expiresAt: undefined, scope: undefined } })
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe('https://api.dropboxapi.com/oauth2/token')
        expect(new URLSearchParams(init.body as string).get('client_secret')).toBe('dropbox-secret')
    })

    it.each([
        ['GitHub', 'RERUN_GITHUB_MCP', 'https://github.com/login/oauth/access_token'],
        ['Asana', 'RERUN_ASANA_MCP', 'https://app.asana.com/-/oauth_token'],
    ])('refreshes a %s token at its pinned endpoint, discovering nothing first', async (_name, env, endpoint) => {
        vi.stubEnv(`${env}_CLIENT_ID`, 'app-id')
        vi.stubEnv(`${env}_CLIENT_SECRET`, 'app-secret')
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'fresh', refresh_token: 'rt2', expires_in: 28_800 }))
        vi.stubGlobal('fetch', fetchMock)
        expect(await rerunClientRefresh('app-id', 'rt')).toMatchObject({ ok: true, token: { accessToken: 'fresh', refreshToken: 'rt2' } })
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe(endpoint)
        expect(new URLSearchParams(init.body as string).get('client_secret')).toBe('app-secret')
    })

    it.each([
        ['invalid_client', 401],
        ['unauthorized_client', 400],
        ['incorrect_client_credentials', 200],
    ])("does not call the person's grant dead when the provider turns Rerun's own app down (%s)", async (error, status) => {
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-rotated')
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error }, { status })))
        expect(await rerunClientRefresh('gh-id', 'rt')).toEqual({ ok: false, refused: false })
    })

    it('reads a GitHub refusal sent with a 200 as refused for good', async () => {
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-secret')
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'bad_refresh_token' })))
        expect(await rerunClientRefresh('gh-id', 'rt')).toEqual({ ok: false, refused: true })
    })

    it('refuses a client id Rerun does not own, dialing nothing', async () => {
        vi.stubEnv('RERUN_X_CLIENT_ID', 'x-id')
        vi.stubEnv('RERUN_X_CLIENT_SECRET', 'x-secret')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-secret')
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'fresh' }))
        vi.stubGlobal('fetch', fetchMock)
        expect(await rerunClientRefresh('not-rerun', 'rt')).toBeNull()
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('reports a grant the provider revoked as refused for good', async () => {
        vi.stubEnv('RERUN_X_CLIENT_ID', 'x-id')
        vi.stubEnv('RERUN_X_CLIENT_SECRET', 'x-secret')
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ error: 'invalid_grant' }, { status: 400 })))
        expect(await rerunClientRefresh('x-id', 'rt')).toEqual({ ok: false, refused: true })
    })
})
