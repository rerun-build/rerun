import { beforeEach, describe, expect, it, vi } from 'vitest'

import { seedSessionTitle } from '@/lib/chat/session-title'

const mocks = vi.hoisted(() => ({ selectMaybeSingle: vi.fn(), selectMaybeSingleWithJoins: vi.fn(), selectMany: vi.fn(), authenticateEngineToken: vi.fn(), openForemanRoutineThread: vi.fn(), openCheckinThread: vi.fn(), ensureForemanAgentRow: vi.fn() }))

vi.mock('next/server', () => ({ after: vi.fn() }))
vi.mock('@rerun/cloud/email', () => ({}))
vi.mock('@/lib/ai/generate-run-title', () => ({ generateRunTitle: vi.fn() }))
vi.mock('@rerun/analytics/server', () => ({ captureServer: vi.fn(), deterministicUuid: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle, selectMaybeSingleWithJoins: mocks.selectMaybeSingleWithJoins, selectMany: mocks.selectMany }))
vi.mock('./chat.service', () => ({ ensureSessionRow: vi.fn() }))
vi.mock('./notification-audience.service', () => ({ participantIdOf: vi.fn(), recordSessionParticipant: vi.fn() }))
vi.mock('./presence.service', () => ({ loadPresence: vi.fn() }))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: mocks.authenticateEngineToken }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: mocks.ensureForemanAgentRow }))
vi.mock('@/lib/foreman/conversation', () => ({ copyToShippedForemanRow: vi.fn(), openForemanRoutineThread: mocks.openForemanRoutineThread }))
vi.mock('@/lib/foreman/checkin-thread', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/foreman/checkin-thread')>()), openCheckinThread: mocks.openCheckinThread }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceMemberEmail: vi.fn(), resolveWorkspaceOwner: vi.fn() }))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: vi.fn(async () => (await import('@rerun/contracts')).RERUN_BRAND) }))

const { recordNotification } = await import('./notification.service')
const { membersReachingBox } = await import('@/app/api/_auth/box-reach')

const members = [
    { user_id: 'admin', role: 'admin' as const, box_scope: 'assigned' },
    { user_id: 'open', role: 'member' as const, box_scope: 'all' },
    { user_id: 'assigned', role: 'member' as const, box_scope: 'assigned' },
    { user_id: 'granted', role: 'member' as const, box_scope: 'assigned' },
]

function boxIs(visibility: string | null, grants: { user_id: string; access: string }[] = []) {
    mocks.selectMaybeSingle.mockResolvedValue({ data: visibility === null ? null : { workspace_id: 1, visibility }, error: null })
    mocks.selectMany.mockResolvedValue({ data: grants, error: null })
}

const ids = (rows: { user_id: string }[]) => rows.map(row => row.user_id)

describe('membersReachingBox', () => {
    beforeEach(() => {
        mocks.selectMaybeSingle.mockReset()
        mocks.selectMany.mockReset()
    })

    it('keeps everyone for a notification that names no Box, without reading anything', async () => {
        expect(ids(await membersReachingBox({} as never, 1, null, members))).toEqual(['admin', 'open', 'assigned', 'granted'])
        expect(mocks.selectMaybeSingle).not.toHaveBeenCalled()
    })

    it('keeps the admins, the members of scope all and the granted ones for an open Box', async () => {
        boxIs('workspace', [{ user_id: 'granted', access: 'use' }])
        expect(ids(await membersReachingBox({} as never, 1, 'box', members))).toEqual(['admin', 'open', 'granted'])
    })

    it('keeps only the admins and the granted members for a restricted Box, in one read of each table', async () => {
        boxIs('restricted', [{ user_id: 'granted', access: 'manage' }])
        expect(ids(await membersReachingBox({} as never, 1, 'box', members))).toEqual(['admin', 'granted'])
        expect(mocks.selectMaybeSingle).toHaveBeenCalledTimes(1)
        expect(mocks.selectMany).toHaveBeenCalledTimes(1)
        expect(mocks.selectMany.mock.calls[0][3]).toEqual({ space_id: 'box' })
    })

    it('reads the role of each member: a Manager reaches a restricted Box whatever its legacy column says', async () => {
        boxIs('restricted')
        mocks.selectMany.mockImplementation(async (_db: unknown, table: string) => ({ data: table === 'workspace_roles' ? [{ id: 'role-manager', kind: 'default', permissions: ['boxes.seeAll'] }] : [], error: null }))
        const manager = { user_id: 'manager', role: 'member' as const, role_id: 'role-manager', box_scope: 'assigned' }
        expect(ids(await membersReachingBox({} as never, 1, 'box', [...members, manager]))).toEqual(['admin', 'manager'])
    })

    it('keeps only the admins when the Box is gone', async () => {
        boxIs(null)
        expect(ids(await membersReachingBox({} as never, 1, 'box', members))).toEqual(['admin'])
    })
})

describe('recordNotification for the Chief of Staff', () => {
    const foremanRow = { id: 'agent-cos', name: 'Chief of Staff', space_id: null, kind: 'foreman' }

    beforeEach(() => {
        mocks.selectMaybeSingle.mockReset()
        mocks.openForemanRoutineThread.mockReset()
        mocks.openCheckinThread.mockReset()
        mocks.authenticateEngineToken.mockResolvedValue({ workspaceId: 7 })
        mocks.selectMaybeSingle.mockResolvedValue({ data: foremanRow, error: null })
        mocks.ensureForemanAgentRow.mockReset().mockResolvedValue('agent-cos')
    })

    it("drops what it says in a white label workspace, which has no Chief of Staff", async () => {
        const { workspaceBrand } = await import('@/lib/brand/workspace')
        const { RERUN_BRAND } = await import('@rerun/contracts')
        vi.mocked(workspaceBrand).mockResolvedValueOnce({ ...RERUN_BRAND, organizationId: 'org-nordlys', name: 'Nordlys' })
        expect(await recordNotification('token', { event: 'agent.session.created', agentId: 'foreman', sessionId: 'engine-2', title: 'check-in', source: 'checkin', timestamp: '2026-11-18T09:00:00.000Z' } as never)).toEqual({ ok: true })
        expect(mocks.ensureForemanAgentRow).not.toHaveBeenCalled()
        expect(mocks.openForemanRoutineThread).not.toHaveBeenCalled()
        expect(mocks.openCheckinThread).not.toHaveBeenCalled()
    })

    // A routine of its own: the engine opened the session, nobody typed in it.
    it('opens a thread for the conversation a routine of its own started, named after the routine', async () => {
        expect(await recordNotification('token', { event: 'agent.session.created', agentId: 'foreman', sessionId: 'engine-2', title: 'schedule: monday-review', source: 'schedule', timestamp: '2026-11-18T09:00:00.000Z' } as never)).toEqual({ ok: true })
        expect(mocks.selectMaybeSingle.mock.calls[0][3]).toEqual({ id: 'agent-cos' })
        expect(mocks.openForemanRoutineThread).toHaveBeenCalledWith(7, 'engine-2', 'schedule: monday-review', undefined, 'schedule')
    })

    it('opens the conversation a coworker started with it as a thread of the member behind the call', async () => {
        mocks.selectMaybeSingleWithJoins.mockResolvedValueOnce({ data: { role: 'member', role_id: null, box_scope: 'all', organization_staff: false, roleRow: null }, error: null })
        const called = { event: 'agent.session.created', agentId: 'foreman', sessionId: 'engine-3', title: 'from scout: the figures', source: 'agent', originAgentId: 'scout', metadata: { authorId: 'ana' }, timestamp: '2026-11-23T09:00:00.000Z' }
        expect(await recordNotification('token', called as never)).toEqual({ ok: true })
        expect(mocks.openForemanRoutineThread).toHaveBeenCalledWith(7, 'engine-3', 'from scout: the figures', { userId: 'ana', status: 'working' }, 'agent')
    })

    it('opens a check-in that decided to speak as a thread waiting to be read', async () => {
        const announced = { event: 'agent.session.created', kind: 'info', agentId: 'foreman', sessionId: 'engine-5', message: 'Your invoices coworker failed three nights in a row.', title: 'Invoices keep failing', source: 'schedule', metadata: { checkin: { reason: 'pulse' }, memberId: 'ana', aboutAgentIds: [] }, timestamp: '2026-11-19T09:00:00.000Z' }
        expect(await recordNotification('token', announced as never)).toEqual({ ok: true })
        expect(mocks.openCheckinThread).toHaveBeenCalledWith(7, announced)
        expect(mocks.openForemanRoutineThread).not.toHaveBeenCalled()
    })

    // Its conversations are each member's own: without its row, nothing says whose one is.
    it('drops what it says when its row cannot be had, rather than tell the whole workspace', async () => {
        mocks.ensureForemanAgentRow.mockRejectedValue(new Error('down'))
        mocks.selectMany.mockReset()
        const finished = { event: 'agent.run.completed', kind: 'info', agentId: 'foreman', sessionId: 'engine-6', runId: 'run-6', message: 'Done', timestamp: '2026-11-23T09:00:00.000Z' }
        expect(await recordNotification('token', finished as never)).toEqual({ ok: true })
        expect(mocks.selectMany).not.toHaveBeenCalled()
        expect(mocks.openForemanRoutineThread).not.toHaveBeenCalled()
    })
})

// RER-1645: every call of one conversation carries on the same thread of the coworker called.
describe('the thread a coworker opens on another one', () => {
    const called = { event: 'agent.session.created', kind: 'info', agentId: 'engine-sam', sessionId: 'engine-call', message: 'Called by Nora', title: 'from Nora: find out whether stand B14 needs power', source: 'agent', originAgentId: 'engine-nora', originSessionId: 'engine-lyon', timestamp: '2026-12-28T09:00:00.000Z' }
    const sam = { id: 'row-sam', name: 'Sam', space_id: null, kind: 'agent' }
    const rows = (caller: { title: string; kind: string; source?: string } | null, callee = sam) => {
        mocks.selectMaybeSingle.mockReset()
        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: callee, error: null })
        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: { id: 'row-nora' }, error: null })
        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: caller, error: null })
    }

    beforeEach(async () => {
        mocks.authenticateEngineToken.mockResolvedValue({ workspaceId: 7 })
        vi.mocked((await import('./chat.service')).ensureSessionRow).mockReset()
    })

    it('is named after the conversation of the caller it serves', async () => {
        rows({ title: 'Lyon trade show launch', kind: 'thread' })
        expect(await recordNotification('token', called as never)).toEqual({ ok: true })
        expect(mocks.selectMaybeSingle.mock.calls[2][3]).toEqual({ agent_id: 'row-nora', engine_session_id: 'engine-lyon' })
        expect(vi.mocked((await import('./chat.service')).ensureSessionRow)).toHaveBeenCalledWith('row-sam', 'engine-call', 'Lyon trade show launch', { status: 'working', source: 'agent', originAgentId: 'row-nora' })
    })

    it("keeps the engine's name when the caller called from its General, or the engine names no conversation", async () => {
        const { ensureSessionRow } = await import('./chat.service')
        rows({ title: 'General', kind: 'general' })
        await recordNotification('token', called as never)
        expect(vi.mocked(ensureSessionRow).mock.calls[0][2]).toBe('from Nora: find out whether stand B14 needs power')

        rows(null)
        await recordNotification('token', { ...called, originSessionId: undefined } as never)
        expect(vi.mocked(ensureSessionRow).mock.calls[1][2]).toBe('from Nora: find out whether stand B14 needs power')
    })

    // RER-2088: Lea called Nora, who calls Sam from that thread.
    it('names the coworker who called, not the one who called them', async () => {
        const { ensureSessionRow } = await import('./chat.service')
        rows({ title: 'from Lea: prepare the Lyon stand', kind: 'thread', source: 'agent' })
        await recordNotification('token', called as never)
        expect(vi.mocked(ensureSessionRow).mock.calls[0][2]).toBe('from Nora: find out whether stand B14 needs power')
    })

    it.each([44, 60])('still does when the title kept of the call stops inside a name of %i characters', async length => {
        const { ensureSessionRow } = await import('./chat.service')
        rows({ title: seedSessionTitle(`from ${'l'.repeat(length)}: prepare the Lyon stand`), kind: 'thread', source: 'agent' })
        await recordNotification('token', called as never)
        expect(vi.mocked(ensureSessionRow).mock.calls[0][2]).toBe('from Nora: find out whether stand B14 needs power')
    })

    it('hands down the subject a called thread itself took from a conversation', async () => {
        const { ensureSessionRow } = await import('./chat.service')
        rows({ title: 'Lyon trade show launch', kind: 'thread', source: 'agent' })
        await recordNotification('token', called as never)
        expect(vi.mocked(ensureSessionRow).mock.calls[0][2]).toBe('Lyon trade show launch')
    })

    it('names the coworker who called the Chief of Staff at the end of a chain', async () => {
        mocks.ensureForemanAgentRow.mockReset().mockResolvedValue('row-cos')
        mocks.openForemanRoutineThread.mockReset()
        rows({ title: 'from Lea: prepare the Lyon stand', kind: 'thread', source: 'agent' }, { id: 'row-cos', name: 'Chief of Staff', space_id: null, kind: 'foreman' })
        await recordNotification('token', { ...called, agentId: 'foreman' } as never)
        expect(mocks.selectMaybeSingle.mock.calls[2][3]).toEqual({ agent_id: 'row-nora', engine_session_id: 'engine-lyon' })
        expect(mocks.openForemanRoutineThread).toHaveBeenCalledWith(7, 'engine-call', 'from Nora: find out whether stand B14 needs power', undefined, 'agent')
    })
})
