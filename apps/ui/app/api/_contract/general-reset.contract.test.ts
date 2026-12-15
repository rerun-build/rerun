import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, keeps, tableResolver, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'

// The phone's Reset General: General leaves as an archived thread, the machine archives it too, and
// nothing is deleted. A thread, or a conversation of another workspace, is refused.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))
const engine = vi.hoisted(() => ({
    setSessionArchived: vi.fn<typeof import('@/lib/engine/client').setSessionArchived>(),
    supportsSessionArchive: vi.fn<typeof import('@/lib/engine/client').supportsSessionArchive>(),
    deleteSession: vi.fn<typeof import('@/lib/engine/client').deleteSession>(),
}))

vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/server', async () => (await import('@/test/mobile-contract')).serverClientMock(state))
vi.mock('@/supabase/session/getServerSession', async importOriginal => (await import('@/test/mobile-contract')).workspaceSessionMock(state, importOriginal))

const AGENT = '1d2e3f40-5a6b-4c7d-8e9f-a0b1c2d3e4f5'
const GENERAL = '2e3f4051-6b7c-4d8e-9fa0-b1c2d3e4f5a6'
const THREAD = '3f405162-7c8d-4e9f-a0b1-c2d3e4f5a6b7'
const FOREIGN = '40516273-8d9e-4fa0-b1c2-d3e4f5a6b7c8'
const box = { workspace_id: 7, space_id: 'space-ops', engine_agent_id: 'scout' }

const sessions = [
    { id: GENERAL, agent_id: AGENT, engine_session_id: 'eng-general', title: 'General', status: 'idle', kind: 'general', source: 'dashboard', updated_at: '2026-12-15T08:00:00.000Z', agent: box },
    { id: THREAD, agent_id: AGENT, engine_session_id: 'eng-thread', title: 'Supplier quotes', status: 'idle', kind: 'thread', source: 'dashboard', updated_at: '2026-12-15T07:00:00.000Z', agent: box },
    { id: FOREIGN, agent_id: 'agent-foreign', engine_session_id: 'eng-foreign', title: 'General', status: 'idle', kind: 'general', source: 'dashboard', updated_at: '2026-12-15T06:00:00.000Z', agent: { workspace_id: 9, space_id: 'space-foreign', engine_agent_id: 'other' } },
]

const reset = async (id: string) => {
    const { POST } = await import('@/app/api/v1/conversations/[id]/reset/route')
    return callRoute(POST, mobileApi.resetGeneral, { params: { id } })
}

describe('resetting General from the phone', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        const rows = tableResolver({
            sessions,
            agents: [{ id: AGENT, name: 'Scout', kind: 'coworker', ...box, space: { visibility: 'workspace' } }],
            spaces: [{ id: 'space-ops', workspace_id: 7, name: 'Ops', visibility: 'workspace' }],
            space_members: [],
            notifications: [],
            engine_pool: [{ id: 'pool-1', engine_host: 'box-007.rerun.internal', engine_api_key: 'key', claimed_by_workspace_id: 7 }],
        })
        state.db = fakeSupabase((table, calls) => {
            if (table === 'sessions' && writeMethodOf(calls) === 'update') return { data: sessions.filter(row => calls.every(call => keeps(row, call))).map(row => ({ id: row.id })) }
            if (writeMethodOf(calls) === 'delete') return { data: null }
            return rows(table, calls)
        })
        state.ctx = contractContext(state.db)
        engine.supportsSessionArchive.mockResolvedValue(true)
        engine.setSessionArchived.mockResolvedValue()
    })

    it('turns General into an archived thread, archived on the machine, never deleted', async () => {
        expect(await expectContract(mobileApi.resetGeneral, await reset(GENERAL))).toBeUndefined()
        const [write] = state.db!.writes('sessions')
        expect(write).toMatchObject({ method: 'update', payload: { kind: 'thread', status: 'idle', archived_at: expect.any(String) } })
        expect(write.filters).toContainEqual({ table: 'sessions', method: 'eq', args: ['kind', 'general'] })
        expect(engine.setSessionArchived).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), 'scout', 'eng-general', true)
        expect(engine.deleteSession).not.toHaveBeenCalled()
    })

    it('answers 409 on a thread and 404 on a conversation of another workspace', async () => {
        expect(await expectContract(mobileApi.resetGeneral, await reset(THREAD), 409)).toMatchObject({ code: 'generalNotResettable' })
        await expectContract(mobileApi.resetGeneral, await reset(FOREIGN), 404)
        expect(engine.setSessionArchived).not.toHaveBeenCalled()
    })
})
