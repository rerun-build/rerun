import { findWorkspaceEngine, getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { putMcpToken, supportsVault } from '@/lib/engine/client'
import { getVaultItem, listVaultItems, patchVaultItem, putVaultToken } from '@/lib/engine/vault-client'
import { type OAuthContext, encodeContext, exchangeCode } from '@/lib/mcp-oauth'
import { mintCallbackGrant } from '@/lib/oauth/mobile-ticket'
import { parkSignIn } from '@/lib/oauth/pending-grant'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getServerSession } from '@/supabase/session/getServerSession'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { cookies } from 'next/headers'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

vi.mock('next/headers', () => ({ cookies: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/session/getServerSession', () => {
    const session = vi.fn()
    return { getServerSession: session, getSessionWorkspace: session }
})
vi.mock('@/app/api/_services/workspace-engine.service', async () => ({ getWorkspaceConnection: vi.fn(), findWorkspaceEngine: vi.fn(), ...(await import('@/app/api/_services/no-engine-error')) }))
vi.mock('@/lib/engine/client', () => ({ putMcpToken: vi.fn(), deleteMcpToken: vi.fn(), supportsVault: vi.fn(async () => false), supportsForemanCoworker: vi.fn(async () => false), listRuns: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ putVaultToken: vi.fn(), listVaultItems: vi.fn(async () => []), getVaultItem: vi.fn(), patchVaultItem: vi.fn() }))
vi.mock('@/lib/oauth/pending-grant', () => ({ parkSignIn: vi.fn() }))
vi.mock('@/lib/mcp-oauth', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/mcp-oauth')>()), exchangeCode: vi.fn() }))

const SESSION_WORKSPACE = 1
const OTHER_WORKSPACE = 2
const STATE = 'state-1'
const COOKIE = `mcp_oauth_${STATE}`

const CONTEXT: OAuthContext = {
    verifier: 'verifier',
    agentId: 'agent-1',
    serverName: 'acme',
    mcpUrl: 'https://mcp.acme.test/mcp',
    tokenEndpoint: 'https://auth.acme.test/token',
    clientId: 'client-1',
    redirectUri: 'https://rerun.test/api/mcp/oauth/callback',
}

let agentWorkspace = SESSION_WORKSPACE
let memberOfAgentWorkspace = true
let role: 'admin' | 'member' = 'admin'
let jar: Record<string, string> = {}

const GRANT = (patch: { agentId?: string } = {}) => mintCallbackGrant({ agentId: CONTEXT.agentId, workspaceId: SESSION_WORKSPACE, userId: 'user-1', jti: 'row-1', ...patch })

function callback(params: Record<string, string>) {
    return GET(new Request(`https://rerun.test/api/mcp/oauth/callback?${new URLSearchParams(params)}`))
}

function withContext(ctx: OAuthContext) {
    jar = { [COOKIE]: encodeContext(ctx) }
}

function deletesStateCookie(res: Response) {
    const header = res.headers.get('set-cookie') ?? ''
    return header.includes(`${COOKIE}=;`) && header.includes('Path=/api/mcp/oauth') && header.includes('Expires=Thu, 01 Jan 1970')
}

let foremanWorkspace = 0

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
    agentWorkspace = SESSION_WORKSPACE
    memberOfAgentWorkspace = true
    role = 'admin'
    jar = {}
    const db = fakeSupabase((table, calls) => {
        const filtered = (column: string, value: unknown) => calls.some(call => call.method === 'eq' && call.args[0] === column && call.args[1] === value)
        if (table === 'agents' && filtered('kind', 'foreman')) {
            foremanWorkspace = calls.find(call => call.method === 'eq' && call.args[0] === 'workspace_id')?.args[1] as number
            return { data: { id: 'cos-1' } }
        }
        if (table === 'agents' && filtered('id', 'cos-1')) return { data: { id: 'cos-1', workspace_id: foremanWorkspace, kind: 'foreman', space_id: null, engine_agent_id: 'foreman', template_id: null, disabled_at: null, disabled_reason: null, space: null } }
        if (table === 'agents') return { data: { workspace_id: agentWorkspace, space_id: 'space-1', engine_agent_id: 'engine-agent', template_id: null, disabled_at: null, disabled_reason: null, workspaces: { subscription_status: 'active', is_sandbox: false }, space: { visibility: 'workspace' } } }
        if (table === 'spaces') return { data: { id: 'space-1', workspace_id: agentWorkspace, visibility: 'workspace' } }
        if (table === 'workspace_members') return { data: memberOfAgentWorkspace ? { user_id: 'user-1', role, box_scope: 'all' } : null }
        return undefined
    })
    withServiceRole(db)
    vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'user-1', workspace_id: SESSION_WORKSPACE }, workspaceRefused: false } as never)
    vi.mocked(cookies).mockResolvedValue({ get: (name: string) => (jar[name] === undefined ? undefined : { name, value: jar[name] }) } as never)
    vi.mocked(getWorkspaceConnection).mockResolvedValue({ baseUrl: 'https://engine.test', apiKey: null })
    vi.mocked(findWorkspaceEngine).mockResolvedValue({ instanceId: 'i1', conn: { baseUrl: 'https://engine.test', apiKey: null }, managed: true })
    vi.mocked(exchangeCode).mockResolvedValue({ accessToken: 'access', refreshToken: 'refresh' })
})

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('GET /api/mcp/oauth/callback', () => {
    it('stores the token on the engine of the agent owned by the caller', async () => {
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        const html = await res.text()
        expect(html).toContain('mcp-oauth-success')
        expect(html).toContain('"serverName":"acme"')
        expect(putMcpToken).toHaveBeenCalledWith({ baseUrl: 'https://engine.test', apiKey: null }, 'engine-agent', 'acme', expect.objectContaining({ accessToken: 'access', refreshToken: 'refresh', resource: CONTEXT.mcpUrl }))
        expect(deletesStateCookie(res)).toBe(true)
    })

    // BrowserAct (RER-401) refuses a refresh that does not name the resource its sign-in named.
    it('hands the engine the resource the server advertised, for its refreshes to name it again', async () => {
        withContext({ ...CONTEXT, mcpUrl: 'https://mcp.acme.test/mcp/', resource: 'https://mcp.acme.test/mcp' })

        await callback({ code: 'code-1', state: STATE })

        expect(putMcpToken).toHaveBeenCalledWith(expect.anything(), 'engine-agent', 'acme', expect.objectContaining({ resource: 'https://mcp.acme.test/mcp' }))
    })

    it('reports the error the provider sent back without exchanging anything', async () => {
        withContext(CONTEXT)

        const res = await callback({ error: 'access_denied', state: STATE })

        expect(await res.text()).toContain('Authorization failed: access_denied')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('renders a hostile provider error as text, before any cookie is read', async () => {
        const res = await callback({ error: '</script><img src=x onerror=alert(1)>' })
        const body = await res.text()

        expect(body).not.toContain('<img')
        expect(body).toContain('Authorization failed: &lt;/script&gt;&lt;img src=x onerror=alert(1)&gt;')
        expect(res.headers.get('x-content-type-options')).toBe('nosniff')
        expect(res.headers.get('content-security-policy')).toContain("default-src 'none'")
    })

    it('refuses a callback without a code', async () => {
        withContext(CONTEXT)

        const res = await callback({ state: STATE })

        expect(await res.text()).toContain('Missing code or state')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('clears the state cookie when the provider answers with an error or no code', async () => {
        withContext(CONTEXT)

        expect(deletesStateCookie(await callback({ error: 'access_denied', state: STATE }))).toBe(true)
        expect(deletesStateCookie(await callback({ state: STATE }))).toBe(true)
        expect(exchangeCode).not.toHaveBeenCalled()
    })

    it('refuses a forged context cookie without exchanging the code', async () => {
        jar = { [COOKIE]: Buffer.from(JSON.stringify({ ...CONTEXT, agentId: 'agent-of-a-victim' })).toString('base64') }

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('Session expired, please retry')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })

    it('asks to retry when the state cookie is gone, and still clears it', async () => {
        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('Session expired, please retry')
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })

    it('writes no token for an agent of another workspace', async () => {
        agentWorkspace = OTHER_WORKSPACE
        memberOfAgentWorkspace = false
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('Authorization failed: Coworker not found')
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })

    it('stores the token for an agent of another workspace the caller belongs to, which a tab may be on', async () => {
        agentWorkspace = OTHER_WORKSPACE
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('mcp-oauth-success')
        expect(putMcpToken).toHaveBeenCalledOnce()
    })

    it("stores the Chief of Staff's token on the engine of the workspace the sign-in started in, not of the one the session last picked", async () => {
        withContext({ ...CONTEXT, agentId: 'foreman', workspaceId: OTHER_WORKSPACE })

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('mcp-oauth-success')
        expect(findWorkspaceEngine).toHaveBeenCalledWith(OTHER_WORKSPACE)
        expect(findWorkspaceEngine).not.toHaveBeenCalledWith(SESSION_WORKSPACE)
        expect(putMcpToken).toHaveBeenCalledWith({ baseUrl: 'https://engine.test', apiKey: null }, 'foreman', 'acme', expect.objectContaining({ accessToken: 'access' }))
    })

    it('writes no token for the Chief of Staff when its sign-in names no workspace, or for a member who is no admin', async () => {
        withContext({ ...CONTEXT, agentId: 'foreman' })
        expect(await (await callback({ code: 'code-1', state: STATE })).text()).toContain('Authorization failed: Coworker not found')

        role = 'member'
        withContext({ ...CONTEXT, agentId: 'foreman', workspaceId: OTHER_WORKSPACE })
        await callback({ code: 'code-1', state: STATE })

        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('writes no token for a member who only uses the Box of the coworker', async () => {
        role = 'member'
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('Only an admin or a manager of this Box can do this')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('writes no token when the caller has no session', async () => {
        vi.mocked(getServerSession).mockResolvedValue({ user: null, workspaceRefused: false } as never)
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('mcp-oauth-error')
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('sends a forged mobile grant back to the app as an error without writing a token', async () => {
        withContext({ ...CONTEXT, mobileGrant: 'forged.signature' })

        const res = await callback({ code: 'code-1', state: STATE })

        expect(res.status).toBe(302)
        const location = new URL(res.headers.get('location') ?? '')
        expect(location.protocol).toBe('rerun:')
        expect(location.searchParams.get('status')).toBe('error')
        expect(location.searchParams.get('message')).toBe('Invalid sign-in grant')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })

    it('refuses a mobile grant signed for a different agent', async () => {
        withContext({ ...CONTEXT, mobileGrant: GRANT({ agentId: 'agent-2' }) })

        const res = await callback({ code: 'code-1', state: STATE })

        expect(new URL(res.headers.get('location') ?? '').searchParams.get('message')).toBe('Invalid sign-in grant')
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('writes no token when a valid mobile grant names a workspace that does not own the agent', async () => {
        agentWorkspace = OTHER_WORKSPACE
        withContext({ ...CONTEXT, mobileGrant: GRANT() })

        const res = await callback({ code: 'code-1', state: STATE })

        expect(new URL(res.headers.get('location') ?? '').searchParams.get('status')).toBe('error')
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('parks the token of a valid mobile grant for the app to claim, and writes nothing on the engine', async () => {
        vi.mocked(getServerSession).mockResolvedValue({ user: null, workspaceRefused: false } as never)
        withContext({ ...CONTEXT, mobileGrant: GRANT() })

        const res = await callback({ code: 'code-1', state: STATE })

        const location = new URL(res.headers.get('location') ?? '')
        expect(location.searchParams.get('status')).toBe('success')
        expect(location.searchParams.get('claim')).toBe('row-1')
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(parkSignIn).toHaveBeenCalledWith(expect.objectContaining({ jti: 'row-1', userId: 'user-1' }), { kind: 'mcp', serverName: 'acme', mcpUrl: CONTEXT.mcpUrl, token: expect.objectContaining({ accessToken: 'access', refreshToken: 'refresh', tokenEndpoint: CONTEXT.tokenEndpoint }) })
        expect(deletesStateCookie(res)).toBe(true)
    })

    describe('pre-registered Asana client', () => {
        const ASANA: OAuthContext = { ...CONTEXT, serverName: 'asana', mcpUrl: 'https://mcp.asana.com/v2/mcp', clientId: 'asana-id' }

        beforeEach(() => {
            vi.stubEnv('RERUN_ASANA_MCP_CLIENT_ID', 'asana-id')
            vi.stubEnv('RERUN_ASANA_MCP_CLIENT_SECRET', 'asana-secret')
        })

        it('hands the engine the secret on the web path', async () => {
            withContext(ASANA)

            await callback({ code: 'code-1', state: STATE })

            expect(putMcpToken).toHaveBeenCalledWith(expect.anything(), 'engine-agent', 'asana', expect.objectContaining({ accessToken: 'access', clientId: 'asana-id', clientSecret: 'asana-secret' }))
        })

        it('parks the mobile bundle without the secret, naming the MCP server for the claim to read it again', async () => {
            vi.mocked(getServerSession).mockResolvedValue({ user: null, workspaceRefused: false } as never)
            withContext({ ...ASANA, mobileGrant: GRANT() })

            await callback({ code: 'code-1', state: STATE })

            expect(parkSignIn).toHaveBeenCalledWith(expect.objectContaining({ jti: 'row-1' }), { kind: 'mcp', serverName: 'asana', mcpUrl: ASANA.mcpUrl, token: expect.objectContaining({ accessToken: 'access', clientId: 'asana-id' }) })
            expect(JSON.stringify(vi.mocked(parkSignIn).mock.calls[0][1])).not.toContain('asana-secret')
        })
    })

    it('parks the secret of a dynamically registered client, which belongs to that registration alone', async () => {
        vi.mocked(getServerSession).mockResolvedValue({ user: null, workspaceRefused: false } as never)
        withContext({ ...CONTEXT, clientSecret: 'dcr-secret', mobileGrant: GRANT() })

        await callback({ code: 'code-1', state: STATE })

        expect(parkSignIn).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ token: expect.objectContaining({ clientSecret: 'dcr-secret' }) }))
    })

    it('ends in the app with the reason when the row of the grant is gone', async () => {
        vi.mocked(parkSignIn).mockRejectedValueOnce(new Error('Sign-in expired, please retry'))
        withContext({ ...CONTEXT, mobileGrant: GRANT() })

        const res = await callback({ code: 'code-1', state: STATE })

        expect(new URL(res.headers.get('location') ?? '').searchParams.get('message')).toBe('Sign-in expired, please retry')
        expect(putMcpToken).not.toHaveBeenCalled()
    })

    it('clears the state cookie when the token exchange fails', async () => {
        vi.mocked(exchangeCode).mockRejectedValue(new Error('token exchange failed (400)'))
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('token exchange failed (400)')
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })

    it('checks the agent belongs to the caller before sending the code to the token endpoint', async () => {
        agentWorkspace = OTHER_WORKSPACE
        memberOfAgentWorkspace = false
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('Coworker not found')
        expect(exchangeCode).not.toHaveBeenCalled()
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(deletesStateCookie(res)).toBe(true)
    })
})

describe('GET /api/mcp/oauth/callback with a Vault', () => {
    const vaultItem = { id: 'item-1', kind: 'service', slug: 'acme', name: 'Acme', status: 'needs_auth', config: {}, skills: [], agentIds: ['engine-agent'], sharedWithAll: false, createdBy: null, createdAt: '', updatedAt: '', envKeys: [], tokens: [], mcpServers: [{ name: 'acme', args: [], env: {}, headers: {} }], oauth: { serverName: 'acme', url: CONTEXT.mcpUrl } }

    it("puts the token on the Vault entry the coworker draws the server from, not in the coworker's folder", async () => {
        vi.mocked(supportsVault).mockResolvedValue(true)
        vi.mocked(listVaultItems).mockResolvedValue([vaultItem] as never)
        withContext(CONTEXT)

        const res = await callback({ code: 'code-1', state: STATE })

        expect(await res.text()).toContain('mcp-oauth-success')
        expect(putVaultToken).toHaveBeenCalledWith(expect.anything(), 'item-1', 'acme', expect.objectContaining({ accessToken: 'access', refreshToken: 'refresh' }))
        expect(putMcpToken).not.toHaveBeenCalled()
        expect(listVaultItems).toHaveBeenCalledWith(expect.anything(), 'engine-agent')
    })

    it("keeps the coworker's own server in its folder on a box that keeps a Vault", async () => {
        vi.mocked(supportsVault).mockResolvedValue(true)
        vi.mocked(listVaultItems).mockResolvedValue([])
        withContext(CONTEXT)

        await callback({ code: 'code-1', state: STATE })

        expect(putMcpToken).toHaveBeenCalledWith(expect.anything(), 'engine-agent', 'acme', expect.objectContaining({ accessToken: 'access' }))
        expect(putVaultToken).not.toHaveBeenCalled()
    })

    describe('started from the Vault itself', () => {
        const VAULT_CONTEXT: OAuthContext = { ...CONTEXT, agentId: '', vault: { itemId: 'item-1', workspaceId: SESSION_WORKSPACE } }

        function signedIn(memberRole: 'admin' | 'member', workspaceId = SESSION_WORKSPACE) {
            vi.mocked(getServerSession).mockResolvedValue({ user: { id: 'user-1', workspace_id: workspaceId }, workspaceRefused: false, membership: { role: memberRole, box_scope: 'all' } } as never)
        }

        beforeEach(() => {
            vi.mocked(supportsVault).mockResolvedValue(true)
            vi.mocked(createServiceRoleClient).mockReturnValue(
                fakeSupabase(table => {
                    if (table === 'agents') return { data: [] }
                    if (table === 'spaces') return { data: [{ id: 'space-1', workspace_id: SESSION_WORKSPACE, visibility: 'workspace' }] }
                    if (table === 'space_members') return { data: [] }
                    return undefined
                }).client,
            )
        })

        it('writes the token to the entry for a member allowed to add to the Vault', async () => {
            signedIn('admin')
            withContext(VAULT_CONTEXT)

            const res = await callback({ code: 'code-1', state: STATE })

            expect(await res.text()).toContain('mcp-oauth-success')
            expect(putVaultToken).toHaveBeenCalledWith(expect.anything(), 'item-1', 'acme', expect.objectContaining({ accessToken: 'access', tokenEndpoint: CONTEXT.tokenEndpoint, resource: CONTEXT.mcpUrl }))
            expect(putMcpToken).not.toHaveBeenCalled()
            expect(deletesStateCookie(res)).toBe(true)
        })

        it('refuses a member who manages no Box, before the code reaches the token endpoint', async () => {
            signedIn('member')
            withContext(VAULT_CONTEXT)

            const res = await callback({ code: 'code-1', state: STATE })

            expect(await res.text()).toContain('mcp-oauth-error')
            expect(exchangeCode).not.toHaveBeenCalled()
            expect(putVaultToken).not.toHaveBeenCalled()
        })

        // RER-710: a scope a call was refused for, which the provider will not grant, must not lock the entry.
        it('forgets the extra scopes the provider refused, so the entry can be connected again', async () => {
            const oauth = { serverName: 'acme', url: 'https://mcp.acme.test/mcp' }
            vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-1', name: 'Acme', oauth: { ...oauth, extraScopes: ['documents:write'], missingScopes: ['documents:write'] } } as never)
            withContext(VAULT_CONTEXT)

            const res = await callback({ error: 'invalid_scope', state: STATE })

            expect(await res.text()).toContain('Acme refused the extra permission')
            expect(patchVaultItem).toHaveBeenCalledWith(expect.anything(), 'item-1', { oauth })
            expect(exchangeCode).not.toHaveBeenCalled()
            expect(deletesStateCookie(res)).toBe(true)
        })

        it('reports the provider error as it is when the entry asked for no extra scope', async () => {
            vi.mocked(getVaultItem).mockResolvedValue({ id: 'item-1', name: 'Acme', oauth: { serverName: 'acme', url: 'https://mcp.acme.test/mcp' } } as never)
            withContext(VAULT_CONTEXT)

            const res = await callback({ error: 'invalid_scope', state: STATE })

            expect(await res.text()).toContain('invalid_scope')
            expect(patchVaultItem).not.toHaveBeenCalled()
        })

        it('refuses a sign-in started in another workspace', async () => {
            signedIn('admin', OTHER_WORKSPACE)
            withContext(VAULT_CONTEXT)

            const res = await callback({ code: 'code-1', state: STATE })

            expect(await res.text()).toContain('another workspace')
            expect(exchangeCode).not.toHaveBeenCalled()
        })

        describe('from the desktop app, finished in the system browser', () => {
            const VAULT_GRANT = (vaultItem = 'item-1') => mintCallbackGrant({ agentId: '', vaultItem, workspaceId: SESSION_WORKSPACE, userId: 'user-1', jti: 'row-1', desktop: 'stable' })

            beforeEach(() => {
                vi.mocked(getServerSession).mockResolvedValue({ user: null, workspaceRefused: false } as never)
            })

            it('parks the token for the app to claim, with no session in that browser', async () => {
                withContext({ ...VAULT_CONTEXT, mobileGrant: VAULT_GRANT() })

                const res = await callback({ code: 'code-1', state: STATE })

                expect(res.status).toBe(302)
                const location = new URL(res.headers.get('location') ?? '')
                expect(location.protocol).toBe('rerun-desktop:')
                expect(location.searchParams.get('status')).toBe('success')
                expect(location.searchParams.get('claim')).toBe('row-1')
                expect(parkSignIn).toHaveBeenCalledWith(expect.objectContaining({ jti: 'row-1', vaultItem: 'item-1' }), { kind: 'mcp', serverName: 'acme', mcpUrl: CONTEXT.mcpUrl, token: expect.objectContaining({ accessToken: 'access', tokenEndpoint: CONTEXT.tokenEndpoint }) })
                expect(putVaultToken).not.toHaveBeenCalled()
                expect(deletesStateCookie(res)).toBe(true)
            })

            it('refuses a grant minted for another entry, or for a coworker', async () => {
                for (const mobileGrant of [VAULT_GRANT('item-2'), GRANT({ agentId: '' })]) {
                    withContext({ ...VAULT_CONTEXT, mobileGrant })

                    const res = await callback({ code: 'code-1', state: STATE })

                    expect(new URL(res.headers.get('location') ?? '').searchParams.get('message')).toBe('Invalid sign-in grant')
                }
                expect(exchangeCode).not.toHaveBeenCalled()
                expect(parkSignIn).not.toHaveBeenCalled()
            })
        })
    })
})
