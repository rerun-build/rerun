import { beforeEach, describe, expect, it, vi } from 'vitest'

import { API_USER, apiCall, mockedHandlers } from '@/ee/test/organization-api-call'

const mocks = vi.hoisted(() => ({ authenticate: vi.fn(), dispatch: vi.fn(), join: vi.fn() }))
vi.mock('@/ee/services/organization-api-keys.service', () => ({ authenticateOrganizationApiKey: mocks.authenticate }))
vi.mock('@/app/api/_services/mcp-account.service', () => ({ dispatchAccountTool: mocks.dispatch }))
vi.mock('@/ee/services/organization-staff.service', () => ({ joinOrganizationWorkspaceAsStaff: mocks.join }))
vi.mock('./handlers', async () => ({ ORGANIZATION_HANDLERS: (await import('@/ee/test/organization-api-call')).mockedHandlers() }))

const { ORGANIZATION_HANDLERS: handlers } = (await import('./handlers')) as unknown as { ORGANIZATION_HANDLERS: ReturnType<typeof mockedHandlers> }
const { handleOrganizationMcp } = await import('./mcp')
const { forgetRateWindows } = await import('./rate-limit')

const USER = '00000000-0000-4000-8000-000000000001'
const INVITATION = '00000000-0000-4000-8000-000000000002'

type Tool = { name: string; inputSchema: { properties?: Record<string, unknown>; required?: string[] } }

async function rpc(body: unknown, key: string | null = 'rko_test') {
    const res = await handleOrganizationMcp(
        new Request('https://app.test/api/mcp/organization', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) }),
    )
    return res
}

async function toolsOf(call = apiCall()): Promise<Tool[]> {
    mocks.authenticate.mockResolvedValue(call)
    return (await (await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json()).result.tools
}

async function callTool(name: string, args: Record<string, unknown>) {
    return (await (await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name, arguments: args } })).json()).result as { content: { text: string }[]; isError?: boolean; structuredContent?: unknown }
}

beforeEach(() => {
    vi.clearAllMocks()
    forgetRateWindows()
    mocks.authenticate.mockResolvedValue(apiCall())
    mocks.join.mockResolvedValue(undefined)
})

describe('the protocol', () => {
    it('answers 401 to a key that opens nothing', async () => {
        mocks.authenticate.mockResolvedValue(null)
        const res = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)
        expect(res.status).toBe(401)
        // Where a client that signs in by OAuth (claude.ai, the ChatGPT app) finds how to.
        expect(res.headers.get('WWW-Authenticate')).toMatch(/^Bearer resource_metadata="https?:\/\/[^"]+\/\.well-known\/oauth-protected-resource\/api\/mcp\/organization"$/)
    })

    it('introduces itself with the name of the organization', async () => {
        const { result } = await (await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })).json()
        expect(result).toMatchObject({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'Nordlys organization' } })
    })

    it('acknowledges a notification, and refuses a body that is not JSON or a method it does not know', async () => {
        expect((await rpc({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202)
        expect((await (await rpc('{nope')).json()).error).toEqual({ code: -32700, message: 'Parse error' })
        expect((await (await rpc({ jsonrpc: '2.0', id: 3, method: 'resources/list' })).json()).error.code).toBe(-32601)
    })
})

describe('tools/list', () => {
    it('lists every operation and the workspace tools once, with the templates of the organization and not those of the library', async () => {
        const names = (await toolsOf()).map(tool => tool.name)
        expect(new Set(names).size).toBe(names.length)
        expect(names).toEqual(expect.arrayContaining(['get_organization', 'create_workspace', 'create_coworker', 'update_organization_brand', 'invite_team_member', 'list_skills', 'upsert_skill', 'list_templates', 'create_template', 'capture_template', 'install_templates']))
        for (const absent of ['list_workspace_tools', 'run_workspace_tool', 'create_agent', 'list_agents', 'list_spaces', 'install_template', 'search_template_library']) expect(names).not.toContain(absent)
    })

    it('lists a workspace tool an operation serves under the same name as that operation', async () => {
        const createBoxes = (await toolsOf()).filter(tool => tool.name === 'create_boxes')
        expect(createBoxes).toHaveLength(1)
        expect(Object.keys(createBoxes[0].inputSchema.properties!).sort()).toEqual(['names', 'workspaceId'])
    })

    it('gives every workspace tool a required workspaceId', async () => {
        const upsert = (await toolsOf()).find(tool => tool.name === 'upsert_skill')!
        expect(upsert.inputSchema.properties).toHaveProperty('workspaceId', expect.objectContaining({ type: 'integer' }))
        expect(upsert.inputSchema.required?.[0]).toBe('workspaceId')
        expect(upsert.inputSchema.required!.length).toBeGreaterThan(1)
    })

    it('reads the arguments of an operation from its path, query and body', async () => {
        const tools = await toolsOf()
        const remove = tools.find(tool => tool.name === 'delete_workspace')!
        expect(Object.keys(remove.inputSchema.properties!).sort()).toEqual(['confirm', 'workspaceId'])
        expect(tools.find(tool => tool.name === 'create_workspace')!.inputSchema.required).toEqual(['name'])
    })

    it('keeps from an admin’s key what only an owner may do', async () => {
        const names = (await toolsOf(apiCall({ role: 'admin' }))).map(tool => tool.name)
        expect(names).toContain('create_workspace')
        for (const ownerOnly of ['update_organization_brand', 'invite_team_member', 'revoke_team_invitation', 'remove_team_member', 'add_workspace_ai_connection', 'replace_workspace_ai_connection_key', 'delete_workspace_ai_connection']) expect(names).not.toContain(ownerOnly)
    })

    it('shows a read key the tools that read only', async () => {
        const names = (await toolsOf(apiCall({ access: 'read' }))).map(tool => tool.name)
        expect(names).toEqual(expect.arrayContaining(['get_organization', 'list_workspaces', 'list_team', 'list_skills']))
        for (const change of ['create_workspace', 'delete_workspace', 'create_coworker', 'upsert_skill']) expect(names).not.toContain(change)
    })
})

describe('tools/call', () => {
    it('splits the arguments of an operation into its path, query and body', async () => {
        handlers.resendWorkspaceInvitation.mockResolvedValue({ email: 'ann@acme.test', inviteUrl: 'https://app.test/invite/t' })
        const result = await callTool('resend_workspace_invitation', { workspaceId: 4, invitationId: INVITATION, notify: false })
        expect(handlers.resendWorkspaceInvitation).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4, invitationId: INVITATION }, query: { notify: false }, body: undefined })
        expect(result.structuredContent).toEqual({ email: 'ann@acme.test', inviteUrl: 'https://app.test/invite/t' })

        await callTool('update_workspace_member', { workspaceId: 4, userId: USER, role: 'admin' })
        expect(handlers.updateWorkspaceMember).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4, userId: USER }, query: {}, body: { role: 'admin' } })
    })

    it('adds an AI connection as the default unless told otherwise, and refuses to delete one unconfirmed', async () => {
        const endpoint = { name: 'Agency models', baseUrl: 'https://models.example.com/v1', apiKey: 'sk-client' }
        handlers.addWorkspaceAiConnection.mockResolvedValue({ connectionId: 'conn-1', name: endpoint.name, baseUrl: endpoint.baseUrl, models: ['large'], headerNames: [], isDefault: true })
        const added = await callTool('add_workspace_ai_connection', { workspaceId: 4, ...endpoint })
        expect(handlers.addWorkspaceAiConnection).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4 }, query: {}, body: { ...endpoint, makeDefault: true } })
        expect(added.structuredContent).toMatchObject({ connectionId: 'conn-1' })

        await callTool('add_workspace_ai_connection', { workspaceId: 4, ...endpoint, headers: { ' X-Tenant ': 'acme' } })
        expect(handlers.addWorkspaceAiConnection).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ body: { ...endpoint, headers: { 'X-Tenant': 'acme' }, makeDefault: true } }))

        const refused = await callTool('add_workspace_ai_connection', { workspaceId: 4, ...endpoint, headers: { Authorization: 'Bearer sk-client' } })
        expect(refused.isError).toBe(true)
        expect(refused.content[0].text).not.toContain('sk-client')

        expect((await callTool('delete_workspace_ai_connection', { workspaceId: 4, connectionId: 'conn-1' })).isError).toBe(true)
        expect(handlers.deleteWorkspaceAiConnection).not.toHaveBeenCalled()
    })

    it('says it is done when the operation answers nothing', async () => {
        const result = await callTool('delete_workspace', { workspaceId: 4, confirm: true })
        expect(handlers.deleteWorkspace).toHaveBeenCalledWith(expect.anything(), { params: { workspaceId: 4 }, query: { confirm: true }, body: undefined })
        expect(JSON.parse(result.content[0].text)).toEqual({ done: true })
        expect(result.isError).toBeUndefined()
    })

    it('runs a workspace tool in the workspace named, as staff of the person who created the key', async () => {
        mocks.dispatch.mockResolvedValue({ skills: [] })
        const result = await callTool('list_skills', { workspaceId: 4, agentId: 'a1' })
        expect(mocks.join).toHaveBeenCalledWith(expect.objectContaining({ userId: API_USER }), 4)
        expect(mocks.dispatch).toHaveBeenCalledWith(expect.objectContaining({ kind: 'user', userId: API_USER, workspaceId: 4, organizationStaff: true }), 'list_skills', { agentId: 'a1' }, { actorUserId: API_USER })
        expect(result.structuredContent).toEqual({ skills: [] })
    })

    it('hands the reason back to the model as a tool error', async () => {
        mocks.authenticate.mockResolvedValue(apiCall({ access: 'read' }))
        const readOnly = await callTool('upsert_skill', { workspaceId: 4, agentId: 'a1' })
        expect(readOnly.isError).toBe(true)
        expect(JSON.parse(readOnly.content[0].text)).toMatchObject({ error: { code: 'read_only_key' } })
        expect(mocks.dispatch).not.toHaveBeenCalled()

        const change = await callTool('create_workspace', { name: 'Acme' })
        expect(JSON.parse(change.content[0].text)).toMatchObject({ error: { code: 'read_only_key' } })
        expect(handlers.createWorkspace).not.toHaveBeenCalled()
    })

    it('knows no tool outside its list', async () => {
        for (const name of ['run_workspace_tool', 'search_template_library', 'nothing']) {
            const result = await callTool(name, { workspaceId: 4 })
            expect(result.isError, name).toBe(true)
            expect(JSON.parse(result.content[0].text), name).toMatchObject({ error: { code: 'not_found' } })
        }
        expect(handlers.runWorkspaceTool).not.toHaveBeenCalled()
        expect(mocks.dispatch).not.toHaveBeenCalled()
    })

    it('refuses a workspace tool without a workspace', async () => {
        const result = await callTool('list_skills', { agentId: 'a1' })
        expect(JSON.parse(result.content[0].text)).toMatchObject({ error: { code: 'invalid_request' } })
        expect(mocks.dispatch).not.toHaveBeenCalled()
    })
})
