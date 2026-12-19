import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({ db: null as unknown, patched: [] as unknown[] }))

vi.mock('server-only', () => ({}))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => (state.db as ReturnType<typeof fakeSupabase>).client }))
vi.mock('@/lib/engine/client', () => ({ patchAgent: async (_conn: unknown, engineAgentId: string, patch: unknown) => void state.patched.push([engineAgentId, patch]) }))
// The organization's team answers to its brand in the workspace it runs, its clients to their own name.
vi.mock('@/app/api/_services/members.service', () => ({
    resolveWorkspaceIdentities: async (_db: unknown, workspaceId: number, ids: string[]) =>
        new Map(ids.map(id => [id, id === 'user-staff' && workspaceId === 31 ? { id: 'organization', email: null, name: 'Northwind Studio', avatarUrl: 'https://cdn.test/northwind.png' } : { id, email: null, name: 'Can Demir', avatarUrl: null }])),
}))

const { approvalsAddressedToOthers, approverOnlyRefusal, heldApprover, refusedForApprover, releaseDepartedApprover, startPastDepartedApprover } = await import('./approver.service')

const WORKSPACE = 31
const CAN = 'user-can'
const EYLUL = 'user-eylul'
const conn = { baseUrl: 'https://engine.test', apiKey: null, workspaceId: WORKSPACE }
const memberRow = (userId: string, workspaceId: number, overrides: object = {}) => ({ user_id: userId, workspace_id: workspaceId, role: 'admin', box_scope: 'all', organization_staff: false, ...overrides })

function world(members = [memberRow(CAN, WORKSPACE), memberRow(EYLUL, WORKSPACE, { role: 'member' })]) {
    const db = fakeSupabase(tableResolver({
        workspace_members: members,
        agents: [{ id: 'agent-1', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'freya' }],
        sessions: [
            { id: 'waits-on-can', agent_id: 'agent-1', engine_session_id: 'engine-1', status: 'awaiting_approval' },
            { id: 'open-card', agent_id: 'agent-1', engine_session_id: 'engine-2', status: 'awaiting_approval' },
        ],
        notifications: [
            { agent_id: 'agent-1', engine_session_id: 'engine-1', kind: 'approval', created_at: '2026-12-17T09:00:00Z', metadata: { input: { approverId: CAN } } },
            { agent_id: 'agent-1', engine_session_id: 'engine-2', kind: 'approval', created_at: '2026-12-17T09:00:00Z', metadata: { input: {} } },
        ],
    }))
    state.db = db
    return db
}

beforeEach(() => {
    state.patched = []
})

describe('the refusal of an engine for a card addressed to someone else', () => {
    it('names the approver of a 403 approver_only', async () => {
        const res = Response.json({ code: 'approver_only', approver: { id: CAN, name: 'Can' } }, { status: 403 })
        expect(await refusedForApprover(res)).toEqual({ id: CAN, name: 'Can' })
        expect(await res.json()).toMatchObject({ code: 'approver_only' })
    })

    it('reads nothing in any other answer', async () => {
        expect(await refusedForApprover(Response.json({ error: 'This coworker is switched off' }, { status: 403 }))).toBeNull()
        expect(await refusedForApprover(Response.json({ code: 'run_in_flight' }, { status: 409 }))).toBeNull()
    })

    it('says who answers, under the name the workspace knows them by', async () => {
        world()
        expect(await approverOnlyRefusal({ id: CAN, name: 'Can' }, WORKSPACE)).toMatchObject({ code: 'approverOnly', params: { name: 'Can Demir' } })
    })

    it('says the brand when the approver is of the organization that runs the workspace', async () => {
        world()
        expect(await approverOnlyRefusal({ id: 'user-staff', name: 'Sam' }, WORKSPACE)).toMatchObject({ code: 'approverOnly', params: { name: 'Northwind Studio' } })
    })

    it('keeps the name the coworker was given when the workspace is not known', async () => {
        world()
        expect(await approverOnlyRefusal({ id: CAN, name: 'Can' }, undefined)).toMatchObject({ code: 'approverOnly', params: { name: 'Can' } })
    })
})

describe('an approver who left', () => {
    it('is taken off the coworker, which frees their cards', async () => {
        world([memberRow(EYLUL, WORKSPACE)])
        expect(await releaseDepartedApprover(conn, 'freya', { id: CAN, name: 'Can' })).toBe(true)
        expect(state.patched).toEqual([['freya', { approver: null }]])
    })

    it('stays while they still reach the coworker', async () => {
        world()
        expect(await releaseDepartedApprover(conn, 'freya', { id: CAN, name: 'Can' })).toBe(false)
        expect(state.patched).toEqual([])
    })

    it('stays when their membership cannot be read', async () => {
        const answer = tableResolver({ agents: [{ id: 'agent-1', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'freya' }] })
        state.db = fakeSupabase((table, calls) => (table === 'workspace_members' ? { data: null, error: { message: 'timeout' } } : answer(table, calls)))
        await expect(releaseDepartedApprover(conn, 'freya', { id: CAN, name: 'Can' })).rejects.toThrow('timeout')
        expect(state.patched).toEqual([])
    })
})

describe('the approver a coworker still has', () => {
    it('is the one set while they reach it', async () => {
        world()
        expect(await heldApprover(conn, 'freya', { id: CAN, name: 'Can' })).toEqual({ id: CAN, name: 'Can' })
        expect(await heldApprover(conn, 'freya', null)).toBeNull()
    })

    it('is nobody once they left, the setting cleared', async () => {
        world([memberRow(EYLUL, WORKSPACE)])
        expect(await heldApprover(conn, 'freya', { id: CAN, name: 'Can' })).toBeNull()
        expect(state.patched).toEqual([['freya', { approver: null }]])
    })
})

describe('a message sent past an approver who left', () => {
    const refused = () => Response.json({ code: 'approver_only', approver: { id: CAN, name: 'Can' } }, { status: 403 })
    const started = () => new Response('data: {}\n\n')

    it('goes again once their cards are freed', async () => {
        world([memberRow(EYLUL, WORKSPACE)])
        const send = vi.fn().mockResolvedValueOnce(refused()).mockResolvedValueOnce(started())
        expect((await startPastDepartedApprover(conn, 'freya', send)).status).toBe(200)
        expect(send).toHaveBeenCalledTimes(2)
    })

    it('comes back refused while the approver still answers', async () => {
        world()
        const send = vi.fn().mockResolvedValue(refused())
        expect(await refusedForApprover(await startPastDepartedApprover(conn, 'freya', send))).toEqual({ id: CAN, name: 'Can' })
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('goes once when nothing refused it', async () => {
        const send = vi.fn().mockResolvedValue(started())
        await startPastDepartedApprover(conn, 'freya', send)
        expect(send).toHaveBeenCalledTimes(1)
    })
})

describe('the approvals « Mark as read » leaves alone', () => {
    it('are the ones waiting on someone else', async () => {
        const db = world()
        expect(await approvalsAddressedToOthers(db.client as never, ['agent-1'], 'all', EYLUL)).toEqual(['waits-on-can'])
    })

    it('are none for the approver', async () => {
        const db = world()
        expect(await approvalsAddressedToOthers(db.client as never, ['agent-1'], 'all', CAN)).toEqual([])
    })
})
