import { workspaceActor } from '@/app/api/_auth/access'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { createAgent } from './agent.service'
import { dispatchAccountTool } from './mcp-account.service'
import { listCatalogServices, searchCatalogServices } from './service-catalog.service'
import { listInstalledServices } from './services.service'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/apps/slack/profile', () => ({ followCoworkerInSlack: vi.fn(async () => {}) }))
vi.mock('@/lib/apps/teams/refresh', () => ({ followCoworkerInTeams: vi.fn(async () => {}) }))
vi.mock('@/lib/engine/client')
vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn(), getConnectionForAgent: vi.fn(), getWorkspaceConnection: vi.fn() }))
vi.mock('./agent.service', () => ({ changeAgentHandle: vi.fn(), createAgent: vi.fn(), deleteAgent: vi.fn(), moveAgentToBox: vi.fn(), renameAgent: vi.fn() }))
vi.mock('./agent-setup.service', () => ({ declareService: vi.fn(), installServiceSlugs: vi.fn() }))
vi.mock('./chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('./service-catalog.service', () => ({ listCatalogServices: vi.fn(), searchCatalogServices: vi.fn() }))
vi.mock('./services.service', () => ({ listInstalledServices: vi.fn(), uninstallService: vi.fn() }))
vi.mock('./mcp-knowledge.service', () => ({ dispatchKnowledgeTool: vi.fn() }))
vi.mock('./box.service', () => ({ deleteBox: vi.fn(), renameBox: vi.fn() }))
vi.mock('@/lib/foreman/box-tools', () => ({ dispatchBoxTool: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))

const WORKSPACE_ID = 7
const BOX = { id: 'box-own', name: 'Sales', workspace_id: WORKSPACE_ID, visibility: 'restricted' }
const MANIFEST = { slug: 'gmail', name: 'Gmail', skills: [], authMethods: [{ id: 'connect', kind: 'composio', inputs: [], mcpServers: [{ name: 'gmail', transport: 'http', url: 'https://hub.test/api/mcp/gmail' }] }] }
const ROW = { slug: 'gmail', name: 'Gmail', enabled: true, replaced_by: null, manifest: MANIFEST }

const readsOne = (calls: readonly SupabaseCall[]) => calls.some(call => call.method === 'maybeSingle')

function resolveRow(table: string, calls: readonly SupabaseCall[]) {
    if (table === 'services') return { data: readsOne(calls) ? ROW : [ROW] }
    if (table === 'spaces') return { data: readsOne(calls) ? BOX : [BOX] }
    return undefined
}

describe('an app only the team turns on', () => {
    const gmail = { slug: 'gmail', name: 'Gmail', category: 'productivity', summary: 'Email', setup: 'needs_auth', setupReason: 'Waits for a sign-in.' }
    const marked = expect.objectContaining({ slug: 'gmail', needsTeamActivation: true, setupReason: expect.stringContaining('contact support') })

    beforeEach(() => {
        vi.clearAllMocks()
        withServiceRole(fakeSupabase(resolveRow))
        vi.mocked(searchCatalogServices).mockResolvedValue([gmail] as never)
        vi.mocked(listCatalogServices).mockResolvedValue([gmail] as never)
    })

    it('says so where a coworker or the Chief of Staff looks for apps', async () => {
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'search_connectors', { query: 'email' })).resolves.toEqual({ connectors: [marked] })
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'list_connectors', {})).resolves.toMatchObject({ connectors: [marked] })
    })

    it('creates the coworker without it, and says which app is missing', async () => {
        vi.mocked(createAgent).mockResolvedValue({ id: 'agent-new', name: 'Scout', handle: 'scout', disabled_at: null } as never)
        vi.mocked(listInstalledServices).mockResolvedValue({ services: [] })
        await expect(dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'create_agent', { name: 'Scout', spaceId: 'box-own', connectors: ['gmail'] })).resolves.toMatchObject({
            agentId: 'agent-new',
            connectorsNotAdded: [{ slug: 'gmail', reason: expect.stringContaining('contact support') }],
        })
    })
})
