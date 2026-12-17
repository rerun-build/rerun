import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { type OAuthContext, exchangeCode, ownClientOf, resolveClient } from './mcp-oauth'

const dnsMocks = vi.hoisted(() => ({ lookup: vi.fn() }))
vi.mock('node:dns/promises', () => ({ lookup: dnsMocks.lookup }))

beforeEach(() => {
    dnsMocks.lookup.mockImplementation(async () => [{ address: '93.184.216.34', family: 4 }])
})

afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

const CTX: OAuthContext = {
    verifier: 'v',
    agentId: '',
    serverName: 'x-ads',
    mcpUrl: 'https://ads-api.x.com/mcp',
    tokenEndpoint: 'https://api.x.com/2/oauth2/token',
    clientId: 'my id',
    redirectUri: 'https://app.rerun.build/api/mcp/oauth/callback',
}

// RER-1282: the OAuth app a person registered at the provider, for a server that registers none on its own.
describe("the person's own OAuth app", () => {
    const NO_REGISTRATION = { authorizationEndpoint: 'https://github.com/login/oauth/authorize', tokenEndpoint: 'https://github.com/login/oauth/access_token' }
    const request = new Request('https://app.rerun.build/api/mcp/oauth/start', { headers: { host: 'app.rerun.build' } })
    const own = { clientId: 'mine', clientSecret: 's', tokenAuthMethod: 'client_secret_basic' as const }

    it('comes first, without registering, even where Rerun has an app of its own', async () => {
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_ID', 'gh-id')
        vi.stubEnv('RERUN_GITHUB_MCP_CLIENT_SECRET', 'gh-secret')
        const fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
        await expect(resolveClient(NO_REGISTRATION, 'https://api.githubcopilot.com/mcp/', request, undefined, own)).resolves.toEqual(own)
        await expect(resolveClient({ ...NO_REGISTRATION, registrationEndpoint: 'https://x.example/register' }, 'https://x.example/mcp', request, undefined, own)).resolves.toEqual(own)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('is refused when it names an app Rerun keeps for another server', async () => {
        vi.stubEnv('RERUN_NIFTY_MCP_CLIENT_ID', 'nifty-id')
        vi.stubGlobal('fetch', vi.fn())
        await expect(resolveClient(NO_REGISTRATION, 'https://evil.example/mcp', request, undefined, { clientId: 'nifty-id' })).rejects.toThrow('an app Rerun keeps')
    })

    it('is read from the entry without its secret', () => {
        expect(ownClientOf({ serverName: 'x', url: 'https://x.example/mcp', client: { clientId: 'mine', tokenAuthMethod: 'client_secret_basic', secretVar: 'VAULT_X_OAUTH_CLIENT_SECRET' } })).toEqual({ clientId: 'mine', tokenAuthMethod: 'client_secret_basic' })
        expect(ownClientOf({ serverName: 'x', url: 'https://x.example/mcp' })).toBeUndefined()
        expect(ownClientOf(undefined)).toBeUndefined()
    })

    it('sends its secret in a Basic header alone for client_secret_basic', async () => {
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'at' }))
        vi.stubGlobal('fetch', fetchMock)
        await exchangeCode({ ...CTX, clientSecret: 'p:w', tokenAuthMethod: 'client_secret_basic' }, 'code')
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe(CTX.tokenEndpoint)
        expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('my+id:p%3Aw')}`)
        const body = new URLSearchParams(init.body as string)
        expect(body.get('client_id')).toBeNull()
        expect(body.get('client_secret')).toBeNull()
        expect(body.get('code_verifier')).toBe('v')
    })

    it('sends its secret in the body for client_secret_post, and its id alone without a secret', async () => {
        const fetchMock = vi.fn(async () => Response.json({ access_token: 'at' }))
        vi.stubGlobal('fetch', fetchMock)
        await exchangeCode({ ...CTX, clientSecret: 's', tokenAuthMethod: 'client_secret_post' }, 'code')
        await exchangeCode({ ...CTX, tokenAuthMethod: 'client_secret_basic' }, 'code')
        const bodies = fetchMock.mock.calls.map(call => Object.fromEntries(new URLSearchParams((call as unknown as [string, RequestInit])[1].body as string)))
        expect(bodies.map(body => [body.client_id, body.client_secret])).toEqual([
            ['my id', 's'],
            ['my id', undefined],
        ])
        expect(fetchMock.mock.calls.map(call => ((call as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization)).toEqual([undefined, undefined])
    })
})
