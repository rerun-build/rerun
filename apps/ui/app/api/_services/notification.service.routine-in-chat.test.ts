import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ client: null as unknown, titled: [] as unknown[] }))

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
vi.mock('./session-preview.service', () => ({ recordAgentReply: async () => {} }))
vi.mock('./ai-account-alert.service', () => ({ alertSignedOutAccounts: async () => {}, closeReconnectedAccounts: async () => {} }))
vi.mock('./chat.service', () => ({ ensureSessionRow: async () => 'session-1' }))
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
    return { sessions: tables.sessions }
}

const { markRunInConversation, recordNotification } = await import('./notification.service')
const sessionRow = (db: ReturnType<typeof world>, id: string) => db.sessions.find(row => row.id === id)

beforeEach(() => {
    state.titled = []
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
