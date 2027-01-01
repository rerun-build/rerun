import { vi } from 'vitest'

import type { ServiceManifest } from '@/lib/services/manifest'
import type { InstalledService } from '@/lib/services/types'
import type { SupabaseCall } from '@/test/supabase-fake'

// What the tests of the account MCP server stand on: the mocked engine client and services, and the coworkers
// and Boxes a fake Supabase answers with. Imported before ./mcp-account.service, so its mocks apply to it.

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/apps/slack/profile', () => ({ followCoworkerInSlack: vi.fn(async () => {}) }))
vi.mock('@/lib/apps/teams/refresh', () => ({ followCoworkerInTeams: vi.fn(async () => {}) }))
vi.mock('@/lib/engine/client')
vi.mock('./workspace-engine.service', () => ({ findWorkspaceEngine: vi.fn(), getConnectionForAgent: vi.fn(), getWorkspaceConnection: vi.fn() }))
vi.mock('./agent.service', () => ({ changeAgentHandle: vi.fn(), createAgent: vi.fn(), deleteAgent: vi.fn(), moveAgentToBox: vi.fn(), renameAgent: vi.fn() }))
vi.mock('./agent-setup.service', () => ({ declareService: vi.fn(), installServiceSlugs: vi.fn() }))
vi.mock('./chat.service', () => ({ ensureSessionRow: vi.fn(), resolveAgentTarget: vi.fn() }))
vi.mock('./service-catalog.service', () => ({ listCatalogServices: vi.fn(), searchCatalogServices: vi.fn() }))
vi.mock('./services.service', () => {
    const loadManifest = vi.fn()
    return {
        allocateServiceInstance: vi.fn(),
        listInstalledServices: vi.fn(),
        loadManifest,
        loadWorkspaceManifest: (slug: string) => loadManifest(slug),
        toAuthMethodSummaries: vi.fn(() => []),
        uninstallService: vi.fn(),
    }
})
vi.mock('./mcp-knowledge.service', () => ({ dispatchKnowledgeTool: vi.fn() }))
vi.mock('./box.service', () => ({ deleteBox: vi.fn(), renameBox: vi.fn() }))
vi.mock('@/lib/foreman/box-tools', () => ({ dispatchBoxTool: vi.fn() }))
vi.mock('@/lib/foreman/member-turn', () => ({ sendForemanTurnAsMember: vi.fn() }))

export const WORKSPACE_ID = 7
const FOREIGN_WORKSPACE_ID = 99

// The API key and the foreman act as the workspace itself, which reaches every Box.
export const ACTOR = { kind: 'workspace', workspaceId: WORKSPACE_ID }

const AGENTS: Record<string, Record<string, unknown>> = {
    'agent-own': { id: 'agent-own', workspace_id: WORKSPACE_ID, kind: 'coworker', space_id: 'box-own', engine_agent_id: 'eng-own' },
    'agent-open': { id: 'agent-open', workspace_id: WORKSPACE_ID, kind: 'coworker', space_id: 'box-open' },
    'cos-row': { id: 'cos-row', workspace_id: WORKSPACE_ID, kind: 'foreman', space_id: null, engine_agent_id: 'foreman' },
    'agent-foreign': { workspace_id: FOREIGN_WORKSPACE_ID, space_id: 'box-foreign', engine_agent_id: 'eng-foreign' },
}

const SPACES = [
    { id: 'box-own', name: 'Sales', workspace_id: WORKSPACE_ID, visibility: 'restricted' },
    { id: 'box-open', name: 'Support', workspace_id: WORKSPACE_ID, visibility: 'workspace' },
    { id: 'box-foreign', name: 'Theirs', workspace_id: FOREIGN_WORKSPACE_ID, visibility: 'workspace' },
]

export function gmailManifest(paidApp = false): ServiceManifest {
    const server = { name: 'gmail', transport: 'http', url: 'https://hub.test/api/mcp/gmail' }
    return { slug: 'gmail', name: 'Gmail', skills: [], authMethods: [{ id: 'connect', kind: paidApp ? 'app' : 'composio', inputs: [], mcpServers: [server] }] } as unknown as ServiceManifest
}

export function installed(key: string, label?: string): InstalledService {
    const [slug, instanceId] = key.split('@')
    return { key, slug, ...(instanceId ? { instanceId } : {}), ...(label ? { label } : {}), name: 'Gmail', icon: null, category: 'productivity', status: 'needs_auth', toolNames: [], installedAt: '2026-10-23T00:00:00.000Z' }
}

export function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

export function resolveRow(table: string, calls: readonly SupabaseCall[]) {
    if (table === 'agents' && eqValue(calls, 'engine_agent_id') !== undefined) {
        const match = Object.entries(AGENTS).find(([, agent]) => agent.engine_agent_id === eqValue(calls, 'engine_agent_id') && agent.workspace_id === eqValue(calls, 'workspace_id'))
        return { data: match ? { id: match[0] } : null }
    }
    if (table === 'agents') return { data: AGENTS[eqValue(calls, 'id') as string] ?? null }
    if (table === 'spaces' && eqValue(calls, 'id') !== undefined && eqValue(calls, 'workspace_id') === undefined) return { data: SPACES.find(space => space.id === eqValue(calls, 'id')) ?? null }
    if (table === 'spaces') return { data: SPACES.filter(space => space.workspace_id === eqValue(calls, 'workspace_id')) }
    return undefined
}
