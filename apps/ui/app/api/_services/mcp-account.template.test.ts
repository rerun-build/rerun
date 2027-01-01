import { workspaceActor } from '@/app/api/_auth/access'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { getAgent, listConnections, listSchedules, listSkills, listTriggers } from '@/lib/engine/client'
import { fakeSupabase, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

import { resolveAgentTarget } from './chat.service'
import { dispatchAccountTool } from './mcp-account.service'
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

const AGENTS: Record<string, Record<string, unknown>> = {
    'agent-own': { id: 'agent-own', workspace_id: WORKSPACE_ID, kind: 'coworker', space_id: 'box-own', engine_agent_id: 'eng-own' },
    'agent-installed': { id: 'agent-installed', workspace_id: WORKSPACE_ID, kind: 'coworker', space_id: 'box-own', engine_agent_id: 'eng-installed', created_at: '2026-12-20T09:12:00.000Z', template: { id: 'tpl-scout', slug: 'lead-scout', title: 'Lead Scout' } },
    'agent-orphan': { id: 'agent-orphan', workspace_id: WORKSPACE_ID, kind: 'coworker', space_id: 'box-own', engine_agent_id: 'eng-orphan', created_at: '2026-12-21T10:00:00.000Z', template: null },
}

function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

function resolveRow(table: string, calls: readonly SupabaseCall[]) {
    if (table === 'agents') return { data: AGENTS[eqValue(calls, 'id') as string] ?? null }
    return undefined
}

describe('get_agent, the template a coworker was installed from', () => {
    let db: FakeSupabase

    beforeEach(() => {
        vi.clearAllMocks()
        db = fakeSupabase(resolveRow)
        withServiceRole(db)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ conn: { url: 'https://engine.test', apiKey: 'key' }, engineAgentId: 'engine-own' } as never)
        vi.mocked(getAgent).mockResolvedValue({ config: { name: 'scout', displayName: 'Scout', setup: { required: false, completedAt: null }, mcpServers: [] }, soul: 'You are Scout.' } as never)
        vi.mocked(listConnections).mockResolvedValue({ connections: [], backups: { backups: [], rerunCreditLastResort: false } } as never)
        vi.mocked(listSkills).mockResolvedValue([])
        vi.mocked(listSchedules).mockResolvedValue([])
        vi.mocked(listTriggers).mockResolvedValue([])
        vi.mocked(listInstalledServices).mockResolvedValue({ services: [] } as never)
    })

    it('names it with the date of the install', async () => {
        const agent = await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-installed' })

        expect(agent).toMatchObject({ template: { id: 'tpl-scout', slug: 'lead-scout', name: 'Lead Scout', installedAt: '2026-12-20T09:12:00.000Z' } })
        expect(agent).not.toHaveProperty('unavailable')
        const select = db.chainsOn('agents').flatMap(chain => chain.filter(call => call.method === 'select')).map(call => call.args[0])
        expect(select).toContain('created_at,template:templates!agents_template_id_fkey(id,slug,title)')
    })

    it('answers null for a coworker made without a template, or whose template was deleted', async () => {
        const own = await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-own' })
        const orphan = await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-orphan' })

        expect(own).toMatchObject({ template: null })
        expect(orphan).toMatchObject({ template: null })
        expect(orphan).not.toHaveProperty('unavailable')
    })

    it('names the template in unavailable when its row cannot be read, so null does not pass for "no template"', async () => {
        withServiceRole(fakeSupabase((table, calls) => (table === 'agents' ? { error: { message: 'connection reset' } } : resolveRow(table, calls))))

        const agent = await dispatchAccountTool(workspaceActor(WORKSPACE_ID), 'get_agent', { agentId: 'agent-installed' })

        expect(agent).toMatchObject({ template: null, unavailable: ['template'], soul: 'You are Scout.' })
    })
})
