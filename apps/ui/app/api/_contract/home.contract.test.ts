import { mobileApi, PERMISSION_KEYS } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase, type SupabaseResolver } from '@/test/supabase-fake'

type Rows<T extends keyof Database['public']['Tables']> = Partial<Database['public']['Tables'][T]['Row']>[]

// The Home of the app: its coworkers, the latest conversation of each, the Boxes, the members, the
// account. The services run for real on a fake database; only what lies past it is replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal, { admin: true }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@rerun/cloud/support', () => ({ SUPPORT_CHAT_ENABLED: true }))
vi.mock('@/supabase/session/getServerSession', async importOriginal => ({ ...(await importOriginal<typeof import('@/supabase/session/getServerSession')>()), getAuthUser: async () => state.ctx?.authUser }))

const agents: Rows<'agents'> = [
    { id: 'agent-scout', name: 'Scout', handle: 'scout', kind: 'coworker', description: 'Finds leads in Lyon', template_id: 'lead-finder', status: 'idle', col: 0, row: 0, workspace_id: 7, space_id: 'space-sales', disabled_at: null, disabled_reason: null },
    { id: 'agent-ledger', name: 'Ledger', handle: 'ledger', kind: 'coworker', description: null, template_id: null, status: 'idle', col: 1, row: 0, workspace_id: 7, space_id: 'space-sales', disabled_at: '2026-11-15T10:00:00.000Z', disabled_reason: 'plan_limit' },
]
const spaces: Rows<'spaces'> = [{ id: 'space-sales', workspace_id: 7, name: 'Sales', created_at: '2026-11-02T09:00:00.000Z', visibility: 'workspace' }]
const sessions: Rows<'sessions'> = [{ id: 'session-1', agent_id: 'agent-scout', origin_agent_id: null, status: 'waiting_human', updated_at: new Date().toISOString() }]

const tables = {
    agents,
    spaces,
    sessions,
    space_members: [],
    engine_pool: [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }],
    workspace_members: [
        { user_id: 'user-ada', workspace_id: 7, role: 'admin', box_scope: 'all', organization_staff: false },
        { user_id: 'user-grace', workspace_id: 7, role: 'member', box_scope: 'assigned', organization_staff: false },
    ],
    workspaces: [{ id: 7, name: 'Atelier Nord', icon_url: null, plan: 'pro', subscription_status: 'active' }],
    users: [{ id: 'user-ada', support_token: '0b6c1f3e-5a2d-4c8e-9f17-3d2a6b8e4c51' }],
    workspace_roles: [
        { id: 'role-admin', workspace_id: 7, kind: 'admin', default_key: null, name: null, permissions: [] },
        { id: 'role-support', workspace_id: 7, kind: 'custom', default_key: null, name: 'Support', permissions: ['coworkers.use', 'brain.read'] },
    ],
}

const users: Record<string, { id: string; email: string; user_metadata: Record<string, string> }> = {
    'user-ada': { id: 'user-ada', email: 'ada@atelier-nord.fr', user_metadata: { full_name: 'Ada Lovelace', avatar_url: 'https://cdn.rerun.build/avatars/ada.png' } },
    'user-grace': { id: 'user-grace', email: 'grace@atelier-nord.fr', user_metadata: { full_name: 'Grace Hopper' } },
}

const CREATED_BOX = '5e4d3c2b-1a0f-4e9d-8c7b-6a5f4e3d2c1b'

// A Box inserted is there for the next read, with the id the database gives it.
function withBoxInserts(read: SupabaseResolver, rows: Rows<'spaces'>): SupabaseResolver {
    return (table, calls) => {
        const insert = calls.find(call => call.method === 'insert')
        if (table !== 'spaces' || !insert) return read(table, calls)
        const row = { id: CREATED_BOX, created_at: '2026-12-14T10:00:00.000Z', visibility: 'workspace' as const, ...(insert.args[0] as object) }
        rows.push(row)
        return { data: row }
    }
}

describe('the Home of the mobile app', () => {
    beforeEach(() => {
        const boxes = spaces.map(row => ({ ...row }))
        const db = fakeSupabase(withBoxInserts(tableResolver({ ...tables, spaces: boxes }), boxes))
        Object.assign(db.client, { auth: { admin: { getUserById: async (id: string) => ({ data: { user: users[id] ?? null } }) } } })
        state.db = db
        state.ctx = contractContext(db)
    })

    it('lists the coworkers, a switched-off one included', async () => {
        const { GET } = await import('@/app/api/v1/agents/route')
        const board = (await expectContract(mobileApi.listAgents, await callRoute(GET, mobileApi.listAgents))) as { id: string; status: string }[]
        expect(board.map(agent => [agent.id, agent.status])).toEqual([
            ['agent-scout', 'waiting_human'],
            ['agent-ledger', 'idle'],
        ])
    })

    it('lists the Boxes the caller reaches', async () => {
        const { GET } = await import('@/app/api/v1/boxes/route')
        expect(await expectContract(mobileApi.listBoxes, await callRoute(GET, mobileApi.listBoxes))).toEqual([{ id: 'space-sales', name: 'Sales', createdAt: '2026-11-02T09:00:00.000Z', managed: true, visibility: 'workspace', access: 'manage' }])
    })

    it('creates a Box next to the others and answers it as the list reads it', async () => {
        const { GET, POST } = await import('@/app/api/v1/boxes/route')
        expect(await expectContract(mobileApi.createBox, await callRoute(POST, mobileApi.createBox, { body: { name: ' Ops ' } }))).toEqual({ id: CREATED_BOX, name: 'Ops', createdAt: '2026-12-14T10:00:00.000Z', managed: true, visibility: 'workspace', access: 'manage' })
        const listed = (await expectContract(mobileApi.listBoxes, await callRoute(GET, mobileApi.listBoxes))) as { name: string }[]
        expect(listed.map(box => box.name)).toEqual(['Sales', 'Ops'])
    })

    it('refuses a Box while the machine of the workspace is being restored', async () => {
        const restoring = { ...tables, engine_pool: [], spaces: [], workspaces: [{ ...tables.workspaces[0], boxes_archived_at: '2026-12-01T00:00:00.000Z' }] }
        // The machine found by the tests before stays in memory: forgotten, the workspace has none.
        const { forgetMachine } = await import('@/lib/engine/engine-memory')
        forgetMachine(7)
        state.db = fakeSupabase(tableResolver(restoring))
        state.ctx = contractContext(state.db)
        const { POST } = await import('@/app/api/v1/boxes/route')
        const res = await callRoute(POST, mobileApi.createBox, { body: { name: 'Ops' } })
        expect(await expectContract(mobileApi.createBox, res, 422)).toMatchObject({ code: 'workspaceRestoring' })
    })

    it('lists the members with the name of their account', async () => {
        const { GET } = await import('@/app/api/v1/members/route')
        expect(await expectContract(mobileApi.listMembers, await callRoute(GET, mobileApi.listMembers))).toEqual([
            { id: 'user-ada', name: 'Ada Lovelace', avatarUrl: 'https://cdn.rerun.build/avatars/ada.png', role: 'admin' },
            { id: 'user-grace', name: 'Grace Hopper', avatarUrl: null, role: 'member' },
        ])
    })

    it('lists the teammates a conversation can mention, the one the Box is closed to greyed out', async () => {
        const { GET } = await import('@/app/api/v1/agents/[id]/mention-members/route')
        expect(await expectContract(mobileApi.listMentionMembers, await callRoute(GET, mobileApi.listMentionMembers, { params: { id: 'agent-scout' } }))).toEqual([
            { id: 'user-ada', name: 'Ada Lovelace', avatarUrl: 'https://cdn.rerun.build/avatars/ada.png', handle: 'ada', canSee: true },
            { id: 'user-grace', name: 'Grace Hopper', avatarUrl: null, handle: 'grace', canSee: false },
        ])
    })

    it('reads the account and its workspace', async () => {
        const { GET } = await import('@/app/api/v1/me/route')
        const me = (await expectContract(mobileApi.getMe, await callRoute(GET, mobileApi.getMe))) as { user: { supportChatToken?: string | null }; workspace: { subscribed: boolean; chiefOfStaff?: boolean } }
        expect(me.workspace.subscribed).toBe(true)
        expect(me.workspace.chiefOfStaff).toBe(true)
        expect(me.user.supportChatToken).toBe('0b6c1f3e-5a2d-4c8e-9f17-3d2a6b8e4c51')
    })

    it('reads the role the caller holds, its name and what it grants', async () => {
        state.ctx = contractContext(state.db!, { role: 'member', roleId: 'role-support', permissions: new Set(['coworkers.use', 'brain.read'] as const) })
        const { GET } = await import('@/app/api/v1/me/route')
        const me = (await expectContract(mobileApi.getMe, await callRoute(GET, mobileApi.getMe))) as { workspace: object }
        expect(me.workspace).toMatchObject({ role: 'member', roleId: 'role-support', roleName: 'Support', permissions: ['coworkers.use', 'brain.read'] })
    })

    it('leaves the Admin role unnamed, for the app to name it', async () => {
        state.ctx = contractContext(state.db!, { roleId: 'role-admin', permissions: new Set(PERMISSION_KEYS) })
        const { GET } = await import('@/app/api/v1/me/route')
        const me = (await expectContract(mobileApi.getMe, await callRoute(GET, mobileApi.getMe))) as { workspace: { roleName?: string | null; permissions?: string[] } }
        expect(me.workspace.roleName).toBeNull()
        expect(me.workspace.permissions).toEqual([...PERMISSION_KEYS])
    })

    it('lists the workspaces the account can switch to, with how many coworkers each holds', async () => {
        const { GET } = await import('@/app/api/v1/workspaces/route')
        expect(await expectContract(mobileApi.listWorkspaces, await callRoute(GET, mobileApi.listWorkspaces))).toEqual([{ id: 7, name: 'Atelier Nord', iconUrl: null, plan: 'pro', subscribed: true, role: 'admin', boxScope: 'all', coworkerCount: 2 }])
    })
})
