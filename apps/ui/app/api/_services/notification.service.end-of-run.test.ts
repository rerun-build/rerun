import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ client: null as unknown, afterResponse: [] as (() => unknown)[], copied: [] as string[] }))

vi.mock('next/server', () => ({ after: (task: () => unknown) => void state.afterResponse.push(task) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.client }))
vi.mock('@rerun/cloud/email', () => ({ pushNotification: async () => {} }))
vi.mock('@rerun/analytics/server', () => ({ captureServer: async () => {}, deterministicUuid: () => 'uuid' }))
vi.mock('@/lib/ai/generate-run-title', () => ({ generateRunTitle: async () => null }))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: async () => ({ workspaceId: WORKSPACE }) }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceMemberEmail: async () => null, resolveWorkspaceOwner: async () => null }))
vi.mock('./ai-account-alert.service', () => ({ alertSignedOutAccounts: async () => {}, closeReconnectedAccounts: async () => {} }))
vi.mock('./chat.service', () => ({ ensureSessionRow: async () => 'session-1' }))
vi.mock('./run-alert.service', () => ({ alertOnRunEnd: async () => {} }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: async () => true }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: async () => 'cos-1' }))
vi.mock('@/lib/foreman/conversation', () => ({ copyToShippedForemanRow: async (id: string) => void state.copied.push(id), openForemanRoutineThread: async () => null }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: async () => {}, workspaceHasWebhooks: async () => false }))

const WORKSPACE = 24
const MEMBER = '00000000-0000-4000-8000-0000000c0001'

// `written`: what each UPDATE that reached the conversation's row wrote. One that matches no row makes
// no new version of it, so Realtime has nothing to hand to the open tabs.
function world(over: Row = {}) {
    const session: Row = { id: 'session-1', agent_id: 'agent-1', engine_session_id: 'engine-1', owner_user_id: MEMBER, source: 'dashboard', status: 'working', title: 'Bakeries', automation_name: null, archived_at: null, last_message: 'Find bakeries', last_message_from: 'user', ...over }
    const tables: Record<string, Row[]> = {
        workspace_members: [{ user_id: MEMBER, workspace_id: WORKSPACE, role: 'admin', box_scope: 'all', organization_staff: false }],
        users: [{ id: MEMBER, email_notification_prefs: { version: 2, email: false } }],
        agents: [
            { id: 'agent-1', name: 'Rita', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'rita' },
            { id: 'cos-1', name: 'Chief of Staff', workspace_id: WORKSPACE, space_id: null, kind: 'foreman', engine_agent_id: 'foreman' },
        ],
        sessions: [session],
    }
    const written: Row[] = []
    const db = fakeSupabase((table, calls) => {
        const method = writeMethodOf(calls)
        if (table === 'notifications' && method === 'insert') return { data: { id: 'notification-1' } }
        const payload = calls.find(call => call.method === method)?.args[0] as Row
        const rows = (tables[table] ?? []).filter(row => calls.every(call => keeps(row, call)))
        if (method === 'update') {
            for (const row of rows) Object.assign(row, payload)
            if (table === 'sessions' && rows.includes(session)) written.push(payload)
        } else if (method) return { data: null }
        if (calls.some(call => call.method === 'single' || call.method === 'maybeSingle')) return { data: rows[0] ?? null }
        return { data: rows, count: rows.length }
    })
    state.client = db.client
    return { session, written }
}

const { recordNotification } = await import('./notification.service')

const ended = (over: Row = {}) => ({ event: 'agent.message.completed', kind: 'done', agentId: 'rita', sessionId: 'engine-1', runId: 'run-1', source: 'dashboard', message: 'Three **bakeries** answered.', timestamp: '2027-01-02T09:00:00.000Z', metadata: { status: 'done' }, ...over })

async function record(payload: Row) {
    expect(await recordNotification('token', payload as never)).toEqual({ ok: true })
    for (const task of state.afterResponse) await task()
}

beforeEach(() => {
    state.afterResponse = []
    state.copied = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
})

// RER-2168: Realtime checks each write of `sessions` against every open tab of every workspace.
describe('the end of a run on its conversation', () => {
    it('writes the status and the line of the reply at once', async () => {
        const { session, written } = world()
        await record(ended())
        expect(written).toHaveLength(1)
        expect(session).toMatchObject({ status: 'idle', limit_resumes_at: null, last_message: 'Three bakeries answered.', last_message_from: 'agent', last_message_author_id: null, last_message_at: expect.any(String) })
    })

    it('does the same for a routine, whose answer comes in its metadata', async () => {
        const { session, written } = world({ source: 'schedule', owner_user_id: null })
        await record(ended({ event: 'agent.schedule.completed', source: 'schedule', message: 'Schedule "Brief" completed', metadata: { status: 'done', finalText: 'Nothing urgent today.' } }))
        expect(written.filter(payload => 'status' in payload || 'last_message' in payload)).toHaveLength(1)
        expect(session).toMatchObject({ status: 'idle', last_message: 'Nothing urgent today.' })
    })

    it('does the same for the Chief of Staff, and still signals the shipped builds', async () => {
        const { session, written } = world({ agent_id: 'cos-1' })
        await record(ended({ agentId: 'foreman' }))
        expect(written).toHaveLength(1)
        expect(session).toMatchObject({ status: 'idle', last_message: 'Three bakeries answered.' })
        expect(state.copied).toEqual(['session-1'])
    })

    it.each([
        ['an archived conversation', { status: 'idle', archived_at: '2027-01-02T08:59:00.000Z' }, 'idle'],
        ['a conversation that waits to be acknowledged', { status: 'awaiting_ack' }, 'awaiting_ack'],
    ])('keeps the reply of %s, whose status does not move', async (_what, over, status) => {
        const { session, written } = world(over)
        await record(ended())
        expect(session).toMatchObject({ status, last_message: 'Three bakeries answered.', last_message_from: 'agent' })
        expect(written).toHaveLength(1)
    })

    it.each([
        ['ended without a word', { message: '' }, 'idle'],
        ['failed', { kind: 'error', message: 'Message failed: 401', metadata: { status: 'error', error: '401' } }, 'error'],
        ['was stopped', { metadata: { status: 'cancelled' } }, 'idle'],
    ])('leaves the last line as it was when the run %s', async (_what, over, status) => {
        const { session, written } = world()
        await record(ended(over))
        expect(session).toMatchObject({ status, last_message: 'Find bakeries', last_message_from: 'user' })
        expect(written).toHaveLength(1)
    })
})
