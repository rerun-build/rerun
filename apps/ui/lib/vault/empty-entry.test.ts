import type { VaultItemSummary } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { patchVaultItem, updateVaultItemEnv } from '@/lib/engine/vault-client'
import { fakeSupabase } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { emptyRetiredRegistrySignIns, emptyRetiredSignIns } from './empty-entry'
import { vaultRegistryEntry } from './registry-view'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/vault-client', () => ({ patchVaultItem: vi.fn(), updateVaultItemEnv: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: null }

const PIPEDRIVE_TOKEN = {
    slug: 'pipedrive',
    name: 'Pipedrive',
    inputs: [{ key: 'PIPEDRIVE_API_TOKEN', label: 'Pipedrive API token', type: 'password', secret: true, required: true }],
    mcpServers: [{ name: 'pipedrive', transport: 'http', url: 'https://mcp.pipedrive.ai/mcp', headers: { 'x-api-token': '${input.PIPEDRIVE_API_TOKEN}' } }],
}
const TREG = {
    slug: 'treg',
    name: 'Treg',
    authMethods: [
        { id: 'oauth', kind: 'oauth', mcpServers: [{ name: 'treg', transport: 'http', url: 'https://mcp.treg.test/mcp', oauth: {} }] },
        { id: 'key', kind: 'key', inputs: [{ key: 'TREG_KEY', label: 'Key', type: 'password', secret: true, required: true }], mcpServers: [{ name: 'treg', transport: 'http', url: 'https://mcp.treg.test/mcp', headers: { Authorization: 'Bearer ${input.TREG_KEY}' } }] },
    ],
}

const item = (slug: string, over: Record<string, unknown> = {}): VaultItemSummary =>
    ({
        id: `item-${slug}`,
        kind: 'service',
        slug,
        name: slug,
        status: 'needs_auth',
        authMethodId: 'default',
        config: {},
        mcpServers: [{ name: slug, transport: 'http', url: `https://mcp.${slug}.test/mcp`, args: [], env: {}, headers: {} }],
        skills: [],
        oauth: { serverName: slug, url: `https://mcp.${slug}.test/mcp` },
        agentIds: [],
        sharedWithAll: false,
        createdBy: null,
        createdAt: '2026-12-20T00:00:00.000Z',
        updatedAt: '2026-12-20T00:00:00.000Z',
        envKeys: [],
        tokens: [],
        ...over,
    }) as unknown as VaultItemSummary

let db: ReturnType<typeof fakeSupabase>

beforeEach(() => {
    vi.clearAllMocks()
    db = withServiceRole(fakeSupabase(table => (table === 'services' ? { data: [{ slug: 'pipedrive', manifest: PIPEDRIVE_TOKEN }, { slug: 'treg', manifest: TREG }] } : undefined)))
    vi.mocked(patchVaultItem).mockImplementation(async (_conn, id, patch) => ({ ...item('pipedrive'), id, ...patch, oauth: undefined }) as unknown as VaultItemSummary)
})

describe('emptyRetiredSignIns', () => {
    it('sends an account still waiting on a sign-in its app dropped back to the install form', async () => {
        const [emptied] = await emptyRetiredSignIns(conn, [item('pipedrive')])

        expect(patchVaultItem).toHaveBeenCalledWith(conn, 'item-pipedrive', { status: 'needs_config', mcpServers: [], skills: [], oauth: null, authMethodId: 'default' })
        expect(updateVaultItemEnv).not.toHaveBeenCalled()
        expect(emptied).toMatchObject({ id: 'item-pipedrive', status: 'needs_config', mcpServers: [] })
    })

    it('leaves an app that still signs in, and an account already connected', async () => {
        const items = [item('treg'), item('pipedrive', { status: 'active', tokens: ['pipedrive'] })]

        await expect(emptyRetiredSignIns(conn, items)).resolves.toBe(items)
        expect(patchVaultItem).not.toHaveBeenCalled()
    })

    it('reads nothing when no account waits on a sign-in', async () => {
        const items = [item('pipedrive', { status: 'needs_config', oauth: undefined })]

        await expect(emptyRetiredSignIns(conn, items)).resolves.toBe(items)
        expect(db.chainsOn('services')).toHaveLength(0)
    })

    it('keeps the account as it was when the box refuses the change', async () => {
        vi.mocked(patchVaultItem).mockRejectedValueOnce(new Error('engine down'))
        const items = [item('pipedrive')]

        await expect(emptyRetiredSignIns(conn, items)).resolves.toBe(items)
    })

    it('does the same for the entries the Vault lends a coworker, and leaves its own', async () => {
        const own = { status: 'needs_auth' as const, config: {}, mcpServers: ['pipedrive'], envKeys: [], skills: [], installedAt: '', oauth: { serverName: 'pipedrive', url: 'https://mcp.pipedrive.ai/mcp' } }
        const reg = { services: { pipedrive: vaultRegistryEntry(item('pipedrive')), 'pipedrive@b2': own } }

        const { services } = await emptyRetiredRegistrySignIns(conn, reg)

        expect(patchVaultItem).toHaveBeenCalledTimes(1)
        expect(services.pipedrive).toMatchObject({ status: 'needs_config', vaultItemId: 'item-pipedrive', mcpServers: [] })
        expect(services.pipedrive.oauth).toBeUndefined()
        expect(services['pipedrive@b2']).toBe(own)
    })
})
