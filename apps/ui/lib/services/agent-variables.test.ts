import { describe, expect, it, vi } from 'vitest'

import type { EngineMcpServer } from '@/lib/engine/types'

import { agentVariableUsage } from './agent-variables'
import type { RegistryEntry, ServiceRegistry } from './registry'

vi.mock('@/lib/engine/client', () => ({ makeDir: vi.fn(), readFileText: vi.fn(), writeFileText: vi.fn(), supportsVault: vi.fn() }))
vi.mock('@/lib/engine/vault-client', () => ({ detachVaultItem: vi.fn(), listVaultItems: vi.fn(), patchVaultItem: vi.fn() }))

const server = (name: string, fields: Partial<EngineMcpServer> = {}): EngineMcpServer => ({ name, args: [], env: {}, headers: {}, ...fields })
const entry = (fields: Partial<RegistryEntry>): RegistryEntry => ({ status: 'active', config: {}, mcpServers: [], envKeys: [], skills: [], installedAt: '', ...fields })
const empty: ServiceRegistry = { services: {} }

describe('agentVariableUsage', () => {
    it('says nothing reads a key the coworker asked for in the chat', () => {
        expect(agentVariableUsage(['OBLIO_CLIENT_SECRET', 'OBLIO_CIF'], [], empty)).toEqual([
            { name: 'OBLIO_CIF', usedBy: [], app: null },
            { name: 'OBLIO_CLIENT_SECRET', usedBy: [], app: null },
        ])
    })

    it('finds a key in every field of a server, as a file too', () => {
        const servers = [server('docs', { headers: { Authorization: 'Bearer ${DOCS_TOKEN}' } }), server('bigquery', { env: { GOOGLE_APPLICATION_CREDENTIALS: '${file:GCP_KEY}' } }), server('cli', { command: 'run-${BIN_NAME}', args: ['--token', '${DOCS_TOKEN}'] }), server('remote', { url: 'https://example.com/mcp?key=${URL_KEY}' })]
        expect(agentVariableUsage(['BIN_NAME', 'DOCS_TOKEN', 'GCP_KEY', 'URL_KEY'], servers, empty)).toEqual([
            { name: 'BIN_NAME', usedBy: ['cli'], app: null },
            { name: 'DOCS_TOKEN', usedBy: ['cli', 'docs'], app: null },
            { name: 'GCP_KEY', usedBy: ['bigquery'], app: null },
            { name: 'URL_KEY', usedBy: ['remote'], app: null },
        ])
    })

    it('names the app of the catalog once, for its server and for a key only its skill reads, and marks the key as its own', () => {
        const registry: ServiceRegistry = {
            services: {
                notion: entry({ mcpServers: ['notion'], envKeys: ['NOTION_TOKEN'] }),
                'hubspot@k3x9ab': entry({ mcpServers: ['hubspot-k3x9ab'], envKeys: ['HUBSPOT_TOKEN_K3X9AB'] }),
                stripe: entry({ envKeys: ['STRIPE_KEY'] }),
            },
        }
        const servers = [server('notion', { env: { NOTION_TOKEN: '${NOTION_TOKEN}' } }), server('hubspot-k3x9ab', { headers: { Authorization: 'Bearer ${HUBSPOT_TOKEN_K3X9AB}' } }), server('scripts', { args: ['--key', '${STRIPE_KEY}'] })]
        expect(agentVariableUsage(['STRIPE_KEY', 'NOTION_TOKEN', 'HUBSPOT_TOKEN_K3X9AB', 'OWN_KEY'], servers, registry)).toEqual([
            { name: 'HUBSPOT_TOKEN_K3X9AB', usedBy: ['hubspot'], app: 'hubspot' },
            { name: 'NOTION_TOKEN', usedBy: ['notion'], app: 'notion' },
            { name: 'OWN_KEY', usedBy: [], app: null },
            { name: 'STRIPE_KEY', usedBy: ['scripts', 'stripe'], app: 'stripe' },
        ])
    })

    it('leaves a Vault entry out: its secret is not in the coworker .env', () => {
        const registry: ServiceRegistry = { services: { 'vault:openai': entry({ envKeys: ['OPENAI_API_KEY'], vaultItemId: 'item-1' }) } }
        expect(agentVariableUsage(['OPENAI_API_KEY'], [], registry)).toEqual([{ name: 'OPENAI_API_KEY', usedBy: [], app: null }])
    })
})
