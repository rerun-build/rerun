import { vi } from 'vitest'

import { type RegistryEntry, type ServiceRegistry, readRegistry } from '@/lib/services/registry'
import { type SupabaseResolver, fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'

// What every test of services.service and service-sign-in.service stands on: the mocked engine, Vault, registry and paid apps, and a
// fake Supabase that serves the catalog below. Imported before the service, so its mocks apply to it.

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn(async () => ({ conn: {}, engineAgentId: 'engine-agent' })) }))
vi.mock('@/lib/services/compiler', () => ({
    compileService: vi.fn(async () => ({ toolNames: [], oauth: null, managed: null, composio: { toolkit: 'gmail', serverName: 'gmail' }, app: null })),
    decompileService: vi.fn(),
}))
vi.mock('@/lib/services/registry', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/services/registry')>()),
    readRegistry: vi.fn(),
    upsertRegistryEntry: vi.fn(),
    removeRegistryEntry: vi.fn(),
}))
vi.mock('@/lib/engine/client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/client')>()),
    supportsVault: vi.fn(async () => false),
    getMcpServerStatuses: vi.fn(async () => []),
}))
vi.mock('@/lib/engine/vault-client', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/engine/vault-client')>()),
    patchVaultItem: vi.fn(),
    updateVaultItemEnv: vi.fn(),
    deleteVaultItem: vi.fn(),
    listVaultItems: vi.fn(async () => []),
}))
vi.mock('@/lib/vault/install', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/vault/install')>()), compileIntoVault: vi.fn() }))
vi.mock('@/app/api/_services/vault.service', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_services/vault.service')>()),
    vaultContext: vi.fn(async () => ({ actor: { kind: 'user', userId: 'user-1' }, byEngineId: new Map() })),
}))
vi.mock('@/lib/services/embed', () => ({ embedText: vi.fn(async () => null), toVectorLiteral: vi.fn() }))
vi.mock('@/lib/services/rerank', () => ({ rerankRelevant: vi.fn() }))
vi.mock('@/lib/foreman/search-docs', () => ({ searchDocs: vi.fn() }))
// The open source build resolves `@rerun/cloud` to `cloud-oss`, with no paid apps; the reset logic under test is the same in both.
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: vi.fn(async () => 'foreman-row') }))
vi.mock('@rerun/cloud/apps.server', () => ({ syncAppConnector: vi.fn(async () => 0), unbindAgent: vi.fn() }))
vi.mock('@rerun/cloud/apps', () => ({ isAppSlug: (value: unknown) => value === 'whatsapp' }))
vi.mock('@/lib/net/public-fetch', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/net/public-fetch')>()), fetchPublic: vi.fn() }))

const composioMethod = { id: 'composio', label: 'Connect', kind: 'composio', recommended: true, composio: { toolkit: 'gmail', authConfigId: 'ac', allowedTools: [] } }
const appMethod = { id: 'app', label: 'Connect', kind: 'app', recommended: true, app: { appSlug: 'whatsapp' } }
const bufferKeyInput = { key: 'BUFFER_KEY', type: 'password', label: 'Buffer personal API key', secret: true, required: true }
const bufferServer = { env: {}, url: 'https://mcp.buffer.com/mcp', args: [], name: 'buffer', headers: { Authorization: 'Bearer ${input.BUFFER_KEY}' }, transport: 'http' }
const MANIFESTS: Record<string, unknown> = {
    buffer: { slug: 'buffer', name: 'Buffer', inputs: [bufferKeyInput], mcpServers: [bufferServer] },
    'linear-key': { slug: 'linear-key', name: 'Linear', inputs: [{ ...bufferKeyInput, key: 'LINEAR_KEY' }], mcpServers: [{ ...bufferServer, name: 'linear', headers: { Authorization: 'Bearer ${input.LINEAR_KEY}' } }] },
    'public-mcp': { slug: 'public-mcp', name: 'Public MCP', mcpServers: [{ ...bufferServer, name: 'public-mcp', headers: {} }] },
    'optional-key': { slug: 'optional-key', name: 'Optional Key', inputs: [{ ...bufferKeyInput, key: 'OPTIONAL_KEY', required: false }], mcpServers: [{ ...bufferServer, name: 'optional-key', headers: { Authorization: 'Bearer ${input.OPTIONAL_KEY}' } }] },
    'stdio-tool': { slug: 'stdio-tool', name: 'Stdio Tool', inputs: [{ ...bufferKeyInput, key: 'TOOL_KEY' }], mcpServers: [{ name: 'stdio-tool', command: 'npx', args: ['stdio-tool'], env: { TOOL_KEY: '${input.TOOL_KEY}' } }] },
    gmail: { slug: 'gmail', name: 'Gmail', authMethods: [{ ...composioMethod, mcpServers: [{ name: 'gmail', transport: 'http', url: 'https://rerun.test/api/mcp/composio/gmail' }] }] },
    'linkedin-pro': { slug: 'linkedin-pro', name: 'LinkedIn Pro', authMethods: [composioMethod] },
    'whatsapp-pro': { slug: 'whatsapp-pro', name: 'WhatsApp Pro', authMethods: [appMethod] },
    shopify: {
        slug: 'shopify',
        name: 'Shopify',
        authMethods: [
            {
                id: 'client_credentials',
                label: 'Client ID and secret',
                kind: 'stdio',
                recommended: true,
                inputs: [
                    { key: 'SHOPIFY_CLIENT_ID', type: 'text', label: 'Client ID', required: true },
                    { key: 'SHOPIFY_CLIENT_SECRET', type: 'password', label: 'Client secret', secret: true, required: true },
                    { key: 'MYSHOPIFY_DOMAIN', type: 'text', label: 'Store domain', required: true },
                ],
                mcpServers: [{ name: 'shopify', command: 'npx', args: ['-y', 'cob-shopify-mcp', 'start'], env: { SHOPIFY_CLIENT_ID: '${input.SHOPIFY_CLIENT_ID}', SHOPIFY_CLIENT_SECRET: '${input.SHOPIFY_CLIENT_SECRET}', SHOPIFY_STORE_DOMAIN: '${input.MYSHOPIFY_DOMAIN}' } }],
            },
            {
                id: 'default',
                label: 'Access token',
                kind: 'stdio',
                inputs: [
                    { key: 'SHOPIFY_ACCESS_TOKEN', type: 'password', label: 'Admin API access token', secret: true, required: true },
                    { key: 'MYSHOPIFY_DOMAIN', type: 'text', label: 'Store domain', required: true },
                ],
                mcpServers: [{ name: 'shopify', command: 'npx', args: ['-y', 'cob-shopify-mcp', 'start'], env: { SHOPIFY_ACCESS_TOKEN: '${input.SHOPIFY_ACCESS_TOKEN}', SHOPIFY_STORE_DOMAIN: '${input.MYSHOPIFY_DOMAIN}' } }],
            },
        ],
    },
}

function eqSlug(calls: readonly { method: string; args: unknown[] }[]): unknown {
    return calls.find(call => call.method === 'eq' && call.args[0] === 'slug')?.args[1]
}

export const entry = (over: Partial<RegistryEntry> = {}): RegistryEntry => ({ status: 'active', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '2026-10-01', ...over })

// `plan`: the agent's workspace, read by the paid-apps rule, absent from the fake unless a test sets it.
// `given`: the apps an organization gave a client workspace accounts of.
export const paidApps: { plan: string | null; given: string[] } = { plan: null, given: [] }

export function useRegistry(reg: ServiceRegistry) {
    vi.mocked(readRegistry).mockResolvedValue(reg)
}

export const catalog: SupabaseResolver = (table, calls) => {
    if (table === 'agents') return paidApps.plan ? { data: { workspace_id: 1 } } : undefined
    if (table === 'workspaces') return { data: { id: 1, plan: paidApps.plan } }
    if (table === 'workspace_apps') return { data: paidApps.given.map(app_slug => ({ app_slug })) }
    if (table !== 'services') return undefined
    // None of these apps is kept for the team to turn on.
    if (calls.some(call => call.args[0] === 'team_activation')) return { data: [] }
    const slug = eqSlug(calls)
    if (typeof slug === 'string') return { data: MANIFESTS[slug] ? { manifest: MANIFESTS[slug], enabled: true } : null }
    return {
        data: [
            { slug: 'gmail', name: 'Gmail', icon: null, category: 'productivity', summary: '', manifest: MANIFESTS.gmail, verified: true },
            { slug: 'notion', name: 'Notion', icon: null, category: 'productivity', summary: '', manifest: { slug: 'notion', name: 'Notion' }, verified: true },
            { slug: 'whatsapp-pro', name: 'WhatsApp Pro', icon: null, category: 'communication', summary: '', manifest: MANIFESTS['whatsapp-pro'], verified: true },
        ],
    }
}

export function resetCatalog() {
    vi.clearAllMocks()
    paidApps.plan = null
    paidApps.given = []
    withServiceRole(fakeSupabase(catalog))
}
