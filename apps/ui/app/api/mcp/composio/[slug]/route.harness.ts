import { vi } from 'vitest'

import { parseServiceRegistryKey } from '@rerun/contracts'
import { loadManifest } from '@/app/api/_services/services.service'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { ComposioApiError, composioUserId, executeTool, getConnectedAccount, type ComposioActingAccount } from '@/lib/composio/client'
import { serviceManifestSchema } from '@/lib/services/manifest'
import { readRegistry, type RegistryEntry } from '@/lib/services/registry'
import { withServiceRole } from '@/test/service-role'
import { fakeSupabase, type FakeSupabase, type SupabaseCall } from '@/test/supabase-fake'

// What every test of the Composio MCP route stands on: the mocked catalog, engine, registry, Vault and
// Composio, the coworkers of workspace 7, and a Gmail manifest. Imported before ./route, so its mocks
// apply to it.

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/services.service', () => {
    const loadManifest = vi.fn()
    return { loadManifest, loadKeptManifest: loadManifest }
})
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: vi.fn(), getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/services/registry', () => ({ readRegistry: vi.fn(), upsertRegistryEntry: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ getVaultItem: vi.fn(), patchVaultItem: vi.fn(async () => ({})) }))
vi.mock('@/app/api/_services/vault-alert.service', () => ({ alertLostVaultEntry: vi.fn(async () => {}) }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: vi.fn(async () => ({ organizationId: null, name: 'Rerun' })) }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/lib/composio/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/composio/client')>()), executeTool: vi.fn(), listToolkitTools: vi.fn(), uploadComposioFile: vi.fn(), getConnectedAccount: vi.fn(), getAuthConfigScopes: vi.fn(), deleteConnectedAccount: vi.fn(async () => {}) }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), fetchRawFile: vi.fn() }))

const BOX_KEY = 'box-key-of-workspace-7'
export const WORKSPACE_ID = 7

export const MIGRATED_COWORKER = '11111111-1111-4111-8111-111111111111'
export const FOREIGN_COWORKER = '99999999-9999-4999-8999-999999999999'

const AGENTS = [
    { id: 'agent-own', workspace_id: WORKSPACE_ID, engine_agent_id: 'engine-own' },
    { id: 'agent-foreign', workspace_id: 99, engine_agent_id: 'engine-foreign' },
    { id: MIGRATED_COWORKER, workspace_id: WORKSPACE_ID, engine_agent_id: 'engine-migrated' },
    { id: FOREIGN_COWORKER, workspace_id: 99, engine_agent_id: 'engine-foreign-migrated' },
]

export const manifest = serviceManifestSchema.parse({
    slug: 'gmail',
    name: 'Gmail',
    authMethods: [{ id: 'composio', kind: 'composio', composio: { toolkit: 'gmail', authConfigId: 'ac_1', allowedTools: ['GMAIL_SEND_EMAIL', 'GMAIL_LIST_THREADS', 'GMAIL_SEARCH_PEOPLE'] } }],
})

// The account a finished sign-in pinned for a Composio user, the one Composio answers for. The route
// caches what it read of an account for the whole file, so a user keeps the same account in every test.
export function pinnedAccountOf(userId: string): string {
    return `ca:${userId}`
}

export function actingAs(userId: string): ComposioActingAccount {
    return { userId, connectedAccountId: pinnedAccountOf(userId) }
}

function pinnedEntry(userId: string): RegistryEntry {
    return { config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '2026-10-01T08:00:00Z', status: 'active', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: pinnedAccountOf(userId) } }
}

// Every coworker's app is signed in, through the account of its own Composio user.
function signedInEntry(engineAgentId: string, key: string): RegistryEntry | undefined {
    const agent = AGENTS.find(row => row.engine_agent_id === engineAgentId)
    return agent ? pinnedEntry(composioUserId(agent.id, parseServiceRegistryKey(key).instanceId)) : undefined
}

async function answerPinnedAccount(_project: unknown, connectedAccountId: string) {
    if (!connectedAccountId.startsWith('ca:')) throw new ComposioApiError(404, `Connected account ${connectedAccountId} not found`)
    return { id: connectedAccountId, userId: connectedAccountId.slice(3), authConfigId: 'ac_1', status: 'ACTIVE', toolkit: 'gmail' }
}

export function eqValue(calls: readonly SupabaseCall[], column: string): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === column)?.args[1]
}

function resolve(table: string, calls: readonly SupabaseCall[]) {
    if (table !== 'agents') return undefined
    const id = eqValue(calls, 'id')
    const match = AGENTS.find(agent => agent.workspace_id === eqValue(calls, 'workspace_id') && (id === undefined ? agent.engine_agent_id === eqValue(calls, 'engine_agent_id') : agent.id === id))
    return { data: match ? { id: match.id } : null }
}

export function request(body: unknown, headers: Record<string, string> = {}) {
    return new Request('https://rerun.test/api/mcp/composio/gmail', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-rerun-key': BOX_KEY, 'x-rerun-agent': 'engine-own', ...headers },
        body: JSON.stringify(body),
    })
}

export function context(slug = 'gmail') {
    return { params: Promise.resolve({ slug }) }
}

export function toolCall(name: string) {
    return { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { to: 'a@b.c' } } }
}

export function resetComposioRoute(): FakeSupabase {
    vi.clearAllMocks()
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const db = fakeSupabase(resolve)
    withServiceRole(db)
    vi.mocked(authenticateEngineToken).mockImplementation(async token => (token === BOX_KEY ? { workspaceId: WORKSPACE_ID } : null))
    vi.mocked(loadManifest).mockResolvedValue(manifest)
    vi.mocked(executeTool).mockResolvedValue({ successful: true, data: { id: 'msg-1' }, error: null })
    vi.mocked(readRegistry).mockImplementation(async (_conn, engineAgentId) => ({ services: new Proxy({}, { get: (_target, key) => (typeof key === 'string' ? signedInEntry(engineAgentId, key) : undefined) }) }))
    vi.mocked(getConnectedAccount).mockImplementation(answerPinnedAccount)
    return db
}
