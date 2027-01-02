import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ client: null as unknown, titled: [] as unknown[], runEnds: [] as unknown[] }))

vi.mock('next/server', () => ({ after: (task: () => unknown) => void task() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.client }))
vi.mock('@rerun/cloud/email', () => ({ pushNotification: async () => {} }))
vi.mock('@rerun/analytics/server', () => ({ captureServer: async () => {}, deterministicUuid: () => 'uuid' }))
vi.mock('@/lib/ai/generate-run-title', () => ({
    generateRunTitle: async (...args: unknown[]) => {
        state.titled.push(args)
        return { title: 'Export retested', nothingToReport: false }
    },
}))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: async () => ({ workspaceId: WORKSPACE }) }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceMemberEmail: async () => null, resolveWorkspaceOwner: async () => null }))
vi.mock('./session-preview.service', () => ({ previewUpdate: () => null, recordAgentReply: async () => {} }))
vi.mock('./ai-account-alert.service', () => ({ alertSignedOutAccounts: async () => {}, closeReconnectedAccounts: async () => {} }))
vi.mock('./chat.service', () => ({ ensureSessionRow: async () => 'session-1' }))
vi.mock('./run-alert.service', () => ({ alertOnRunEnd: async (_workspaceId: number, end: unknown) => void state.runEnds.push(end) }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: async () => {}, workspaceHasWebhooks: async () => false }))

const WORKSPACE = 24
const MEMBER = '00000000-0000-4000-8000-0000000c0001'
const CHAT = { id: 'session-chat', agent_id: 'agent-1', engine_session_id: 'engine-chat', owner_user_id: MEMBER, source: 'dashboard', status: 'idle', title: 'Test the export', automation_name: null, outcome: null }
const ROUTINE_THREAD = { id: 'session-routine', agent_id: 'agent-1', engine_session_id: 'engine-routine', owner_user_id: null, source: 'schedule', status: 'working', title: 'Daily brief', automation_name: null, outcome: null }

// Rows that the updates of the code under test change, read back by the next call.
function world() {
    const tables: Record<string, Row[]> = {
        workspace_members: [{ user_id: MEMBER, workspace_id: WORKSPACE, role: 'admin', box_scope: 'all', organization_staff: false }],
        users: [{ id: MEMBER, email_notification_prefs: { version: 2, email: false } }],
        agents: [{ id: 'agent-1', name: 'Rita', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'rita' }],
        sessions: [{ ...CHAT }, { ...ROUTINE_THREAD }],
    }
    const db = fakeSupabase((table, calls) => {
        const method = writeMethodOf(calls)
        if (table === 'notifications' && method === 'insert') return { data: { id: 'notification-1' } }
        const rows = (tables[table] ?? []).filter(row => calls.every(call => keeps(row, call)))
        const write = calls.find(call => call.method === method)
        if (method === 'update') for (const row of rows) Object.assign(row, write?.args[0] as Row)
        else if (method) return { data: write?.args[0] ?? null }
        if (calls.some(call => call.method === 'single' || call.method === 'maybeSingle')) return { data: rows[0] ?? null }
        return { data: rows }
    })
    state.client = db.client
    return { sessions: tables.sessions, writes: db.writes }
}

const { markRunInConversation, recordNotification } = await import('./notification.service')
const sessionRow = (db: ReturnType<typeof world>, id: string) => db.sessions.find(row => row.id === id)

beforeEach(() => {
    state.titled = []
    state.runEnds = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

// RER-1186: a routine created in a chat runs in that chat.
describe('a routine run in the chat it was created from', () => {
    it('marks the chat working, so an open chat attaches to the run', async () => {
        const db = world()
        expect(await markRunInConversation(WORKSPACE, 'rita', 'engine-chat')).toBe(true)
        expect(sessionRow(db, 'session-chat')?.status).toBe('working')
    })

    it("leaves a routine's own thread to the session it opened", async () => {
        const db = world()
        sessionRow(db, 'session-routine')!.status = 'idle'
        expect(await markRunInConversation(WORKSPACE, 'rita', 'engine-routine')).toBe(false)
        expect(sessionRow(db, 'session-routine')?.status).toBe('idle')
    })

    it('keeps the title of the chat once the run is over', async () => {
        const db = world()
        await recordNotification('token', {
            event: 'agent.schedule.completed',
            kind: 'done',
            agentId: 'rita',
            sessionId: 'engine-chat',
            runId: 'run-1',
            source: 'schedule',
            message: 'Schedule "Retest export" completed',
            timestamp: '2026-12-15T10:11:00.000Z',
            metadata: { source: 'schedule', status: 'done', scheduleSlug: 'retest-export', finalText: 'Time to run the export test again.' },
        } as never)
        expect(state.titled).toEqual([])
        expect(sessionRow(db, 'session-chat')).toMatchObject({ title: 'Test the export', automation_name: null, outcome: null })
    })
})

// RER-1295: a check that found nothing new leaves no message in the chat, and tells nobody.
describe('a routine check in the chat that found nothing new', () => {
    it('puts the chat back to rest without filing a notification', async () => {
        const db = world()
        sessionRow(db, 'session-chat')!.status = 'working'
        await recordNotification('token', {
            event: 'agent.schedule.completed',
            kind: 'done',
            agentId: 'rita',
            sessionId: 'engine-chat',
            runId: 'run-2',
            source: 'schedule',
            message: 'Schedule "Refund requests" completed',
            timestamp: '2026-12-17T10:31:00.000Z',
            metadata: { source: 'schedule', status: 'done', scheduleSlug: 'refunds', outcome: 'nothing_new' },
        } as never)
        expect(sessionRow(db, 'session-chat')).toMatchObject({ status: 'idle', title: 'Test the export' })
        expect(db.writes('notifications')).toEqual([])
        expect(state.titled).toEqual([])
        // It went through: the failure streak of its routine is closed.
        expect(state.runEnds).toMatchObject([{ failed: false, event: 'agent.schedule.completed', metadata: { scheduleSlug: 'refunds' } }])
    })

    it('still files a failed check, and leaves the chat on its error', async () => {
        const db = world()
        sessionRow(db, 'session-chat')!.status = 'working'
        await recordNotification('token', {
            event: 'agent.schedule.completed',
            kind: 'error',
            agentId: 'rita',
            sessionId: 'engine-chat',
            runId: 'run-3',
            source: 'schedule',
            message: 'Schedule "Refund requests" failed: Gmail stopped answering',
            timestamp: '2026-12-17T11:10:00.000Z',
            metadata: { source: 'schedule', status: 'error', scheduleSlug: 'refunds', sourceName: 'Refund requests', error: 'Gmail stopped answering' },
        } as never)
        expect(sessionRow(db, 'session-chat')?.status).toBe('error')
        expect(db.writes('notifications')).toMatchObject([{ method: 'insert', payload: { kind: 'error', engine_session_id: 'engine-chat', engine_run_id: 'run-3' } }])
    })
})

// RER-1368: someone answered in the thread of a routine or a check-in, and asked for a follow-up there.
describe('a routine run carrying on the thread of a routine', () => {
    const completed = (metadata: Record<string, unknown>) =>
        recordNotification('token', {
            event: 'agent.schedule.completed',
            kind: 'done',
            agentId: 'rita',
            sessionId: 'engine-routine',
            runId: 'run-2',
            source: 'schedule',
            message: 'Schedule "Check again" completed',
            timestamp: '2026-12-17T15:01:00.000Z',
            metadata: { source: 'schedule', status: 'done', scheduleSlug: 'check-again', finalText: 'The post went out.', ...metadata },
        } as never)

    it('marks that thread working when the engine says the run carries it on', async () => {
        const db = world()
        sessionRow(db, 'session-routine')!.status = 'idle'
        expect(await markRunInConversation(WORKSPACE, 'rita', 'engine-routine', true)).toBe(true)
        expect(sessionRow(db, 'session-routine')?.status).toBe('working')
    })

    it('keeps the title of that thread once the run is over', async () => {
        const db = world()
        await completed({ inConversation: true })
        expect(state.titled).toEqual([])
        expect(sessionRow(db, 'session-routine')).toMatchObject({ title: 'Daily brief', automation_name: null, outcome: null })
    })

    it("still titles a routine's own thread after its run", async () => {
        const db = world()
        await completed({})
        expect(state.titled).toHaveLength(1)
        expect(sessionRow(db, 'session-routine')).toMatchObject({ title: 'Export retested', automation_name: 'Daily brief' })
    })
})
