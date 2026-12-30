import { DEFAULT_ROLE_PERMISSIONS, type PermissionKey } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Actor } from '@/app/api/_auth/access'
import type { DataGrant } from '@/lib/published/data-grants'

vi.spyOn(console, 'warn').mockImplementation(() => {})

const { selectAll, selectMaybeSingle, listDbTables, update } = vi.hoisted(() => ({
    selectAll: vi.fn(),
    selectMaybeSingle: vi.fn(),
    listDbTables: vi.fn(),
    update: vi.fn(),
}))

vi.mock('@/supabase/supabase-helpers', () => ({ selectAll, selectMaybeSingle }))
vi.mock('@/supabase/serviceRole', () => ({
    createServiceRoleClient: () => ({
        from: () => ({ update: (payload: unknown) => (update(payload), { eq: () => ({ eq: async () => ({ error: null }) }) }) }),
    }),
}))
vi.mock('@/app/api/_auth/access', async importOriginal => ({ ...(await importOriginal<typeof import('@/app/api/_auth/access')>()), visibleAgentIds: async () => 'all' }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: async () => ({ baseUrl: 'http://engine', apiKey: 'k' }) }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), listDbTables }))

const { getPageData, updatePageData } = await import('./published-data')
const { workspaceActor } = await import('@/app/api/_auth/access')

const WORKSPACE = workspaceActor(12)

const ANA = '7b0e2c1a-0000-4000-8000-000000000001'
const LEO = '7b0e2c1a-0000-4000-8000-000000000002'

function storeGrants(grants: unknown[]) {
    selectMaybeSingle.mockResolvedValue({ data: { data_tables: grants } })
}

beforeEach(() => {
    vi.clearAllMocks()
    selectAll.mockResolvedValue({
        data: [
            { id: ANA, name: 'Ana', engine_agent_id: 'ana' },
            { id: LEO, name: 'Leo', engine_agent_id: 'leo' },
        ],
    })
    listDbTables.mockImplementation(async (_conn: unknown, base: string) => {
        if (base === '/shared/data') return [{ name: 'clients', columns: [], rows: 3 }]
        if (base === '/agents/ana/data') throw new Error('engine timeout')
        return [{ name: 'notes', columns: [], rows: 1 }]
    })
})

describe('a coworker database the machine could not list', () => {
    const anaDeals: DataGrant = { database: ANA, table: 'deals', grant: 'write' }

    it('still shows its grants, the row count unknown', async () => {
        storeGrants([anaDeals])
        const data = await getPageData(WORKSPACE, 'directory')
        expect(data.listed).toEqual([{ database: ANA, owner: 'Ana', table: 'deals', rows: null, grant: 'write' }])
        expect(listDbTables).toHaveBeenCalledWith(expect.anything(), '/shared/data', { counts: true })
    })

    it('keeps them when another grant changes', async () => {
        storeGrants([anaDeals])
        await updatePageData(WORKSPACE, 'directory', [anaDeals, { database: 'shared', table: 'clients', grant: 'read' }])
        expect(update).toHaveBeenCalledWith({ data_tables: [anaDeals, { database: 'shared', table: 'clients', grant: 'read' }] })
    })

    it('lets them be lowered or removed, never raised nor added', async () => {
        storeGrants([{ ...anaDeals, grant: 'read' }])
        await updatePageData(WORKSPACE, 'directory', [{ ...anaDeals, grant: 'write' }, { database: ANA, table: 'leads', grant: 'read' }])
        expect(update).toHaveBeenLastCalledWith({ data_tables: [] })

        storeGrants([anaDeals])
        await updatePageData(WORKSPACE, 'directory', [{ ...anaDeals, grant: 'read' }])
        expect(update).toHaveBeenLastCalledWith({ data_tables: [{ ...anaDeals, grant: 'read' }] })

        await updatePageData(WORKSPACE, 'directory', [])
        expect(update).toHaveBeenLastCalledWith({ data_tables: [] })
    })
})

describe('the shared database of a page', () => {
    const holding = (permissions: readonly PermissionKey[]): Actor => ({ kind: 'user', userId: 'u', workspaceId: 12, role: 'member', boxScope: 'all', permissions: new Set(permissions) })
    const clients = (grant: DataGrant['grant']): DataGrant => ({ database: 'shared', table: 'clients', grant })
    const offered = async (actor: Actor) => (await getPageData(actor, 'directory')).others.map(table => table.table)

    it('is offered only to a role that reads the Brain', async () => {
        storeGrants([])
        expect(await offered(holding(DEFAULT_ROLE_PERMISSIONS.billing))).not.toContain('clients')
        expect(await offered(holding(DEFAULT_ROLE_PERMISSIONS.viewer))).toContain('clients')
    })

    it('is given to a page to read with the right to read it, to write with the right to edit it', async () => {
        storeGrants([])
        const given = async (permissions: PermissionKey[], grant: DataGrant['grant']) => (await updatePageData(holding(['publishing.workspace', ...permissions]), 'directory', [clients(grant)])).listed.length
        expect(await given([], 'read')).toBe(0)
        expect(await given(['brain.read'], 'read')).toBe(1)
        expect(await given(['brain.read'], 'write')).toBe(0)
        expect(await given(['brain.read', 'brain.edit'], 'write')).toBe(1)
    })
})
