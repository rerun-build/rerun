import { HITL_CANCELLED, serializeAnswers } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, keeps, writeMethodOf } from '@/test/supabase-fake'

type Row = Record<string, unknown>
const state = vi.hoisted(() => ({ client: null as unknown, copied: [] as string[] }))

vi.mock('next/server', () => ({ after: () => {} }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.client }))
vi.mock('@rerun/cloud/email', () => ({ pushNotification: async () => {} }))
vi.mock('@rerun/analytics/server', () => ({ captureServer: async () => {}, deterministicUuid: () => 'uuid' }))
vi.mock('@/lib/ai/generate-run-title', () => ({ generateRunTitle: async () => null }))
vi.mock('./workspace-engine.service', () => ({ authenticateEngineToken: async () => ({ workspaceId: WORKSPACE }) }))
vi.mock('./workspace-owner.service', () => ({ resolveWorkspaceMemberEmail: async () => null, resolveWorkspaceOwner: async () => null }))
vi.mock('./session-preview.service', () => ({ previewUpdate: () => null, recordAgentReply: async () => {}, recordSentMessage: async () => {} }))
vi.mock('./ai-account-alert.service', () => ({ alertSignedOutAccounts: async () => {}, closeReconnectedAccounts: async () => {} }))
vi.mock('./run-alert.service', () => ({ alertOnRunEnd: async () => {} }))
vi.mock('@/lib/foreman/availability.server', () => ({ workspaceHasChiefOfStaff: async () => true }))
vi.mock('@/lib/foreman/agent-row', () => ({ ensureForemanAgentRow: async () => 'cos-1' }))
vi.mock('@/lib/foreman/conversation', () => ({ copyToShippedForemanRow: async (id: string) => void state.copied.push(id), openForemanRoutineThread: async () => null }))
vi.mock('@/lib/webhooks/emit', () => ({ emitWebhookEvent: async () => {}, workspaceHasWebhooks: async () => false }))

const WORKSPACE = 24
const ANA = '00000000-0000-4000-8000-0000000c0001'
const BEN = '00000000-0000-4000-8000-0000000c0002'

const at = (hour: number) => `2026-12-29T${String(hour).padStart(2, '0')}:00:00.000Z`

function run(hour: number, over: Row = {}): Row {
    const id = `run-${hour}`
    return { id, agent_id: 'agent-1', engine_session_id: `engine-${id}`, owner_user_id: null, source: 'schedule', automation_name: 'Daily brief', title: 'Daily brief', status: 'working', archived_at: null, limit_resumes_at: null, created_at: at(hour), agent: { kind: 'coworker' }, ...over }
}

function world(sessions: Row[], extra: Record<string, Row[]> = {}) {
    const tables: Record<string, Row[]> = {
        workspace_members: [ANA, BEN].map(user_id => ({ user_id, workspace_id: WORKSPACE, role: 'admin', box_scope: 'all', organization_staff: false })),
        users: [ANA, BEN].map(id => ({ id, email_notification_prefs: { version: 2, email: false } })),
        agents: [
            { id: 'agent-1', name: 'Rita', workspace_id: WORKSPACE, space_id: null, kind: 'coworker', engine_agent_id: 'rita' },
            { id: 'cos-1', name: 'Chief of Staff', workspace_id: WORKSPACE, space_id: null, kind: 'foreman', engine_agent_id: 'foreman' },
        ],
        sessions,
        notifications: [],
        session_participants: [],
        ...extra,
    }
    const db = fakeSupabase((table, calls) => {
        const method = writeMethodOf(calls)
        const write = calls.find(call => call.method === method)
        if (method === 'insert') {
            const row = { id: `${table}-${tables[table]?.length ?? 0}`, ...(write?.args[0] as Row) }
            tables[table] = [...(tables[table] ?? []), row]
            return { data: row }
        }
        let rows = (tables[table] ?? []).filter(row => calls.every(call => keeps(row, call)))
        if (method === 'update') for (const row of rows) Object.assign(row, write?.args[0] as Row)
        else if (method) return { data: null }
        if (calls.some(call => call.method === 'order' && call.args[0] === 'notified_at')) rows = [...rows].sort((a, b) => String(b.notified_at).localeCompare(String(a.notified_at)))
        if (calls.some(call => call.method === 'single' || call.method === 'maybeSingle')) return { data: rows[0] ?? null }
        const range = calls.find(call => call.method === 'range')
        if (range) rows = rows.slice(range.args[0] as number, (range.args[1] as number) + 1)
        return { data: rows, count: rows.length }
    })
    state.client = db.client
    return db
}

const { recordNotification } = await import('./notification.service')
const { recordMessageSent } = await import('./chat.service')

type Asked = 'question' | 'approval' | 'connector'

async function asks(session: Row, kind: Asked = 'question', input: Row = { questions: [{ question: 'Which list should I use?' }] }) {
    const result = await recordNotification('token', {
        event: 'agent.notification',
        kind,
        agentId: session.agent_id === 'cos-1' ? 'foreman' : 'rita',
        sessionId: session.engine_session_id,
        runId: `engine-${String(session.id)}`,
        source: 'schedule',
        message: 'Which list should I use?',
        timestamp: session.created_at,
        metadata: { toolCallId: 'call-1', toolName: 'ask_user', input },
    } as never)
    expect(result).toEqual({ ok: true })
}

const statuses = (sessions: Row[]) => sessions.map(session => session.status)

let errors: ReturnType<typeof vi.spyOn>
beforeEach(() => {
    state.copied = []
    errors = vi.spyOn(console, 'error').mockImplementation(() => {})
})

// RER-1899
describe('a routine that asks again at every run', () => {
    it('leaves one question waiting after three runs nobody answered, and none once the last is answered', async () => {
        const runs = [run(8), run(9), run(10)]
        world(runs)
        for (const each of runs) await asks(each)
        expect(statuses(runs)).toEqual(['idle', 'idle', 'awaiting_question'])

        await recordMessageSent('run-10', { userId: ANA } as never, 'The customers one')
        expect(statuses(runs)).toEqual(['idle', 'idle', 'working'])
        expect(errors).not.toHaveBeenCalled()
    })

    it('replaces a question by the next one whatever its words', async () => {
        const runs = [run(8), run(9)]
        world(runs)
        await asks(runs[0])
        await asks(runs[1], 'question', { questions: [{ question: 'May I skip today?' }] })
        expect(statuses(runs)).toEqual(['idle', 'awaiting_question'])
    })

    it('does the same for an app to connect, and never lets one kind replace the other', async () => {
        const runs = [run(7, { status: 'awaiting_question' }), run(8), run(9)]
        world(runs)
        await asks(runs[1], 'connector', { services: [{ slug: 'notion' }] })
        await asks(runs[2], 'connector', { services: [{ slug: 'notion' }] })
        expect(statuses(runs)).toEqual(['awaiting_question', 'idle', 'awaiting_connector'])
    })

    it('leaves every approval to be decided', async () => {
        const runs = [run(8), run(9)]
        world(runs)
        for (const each of runs) await asks(each, 'approval', { approvals: [{ action: 'Send the invoice' }] })
        expect(statuses(runs)).toEqual(['awaiting_approval', 'awaiting_approval'])
    })

    it.each([
        ['another routine', { automation_name: 'Weekly report' }],
        ['another coworker', { agent_id: 'agent-2' }],
        ['a webhook call of the same name', { source: 'trigger' }],
        ['a chat', { source: 'dashboard', automation_name: null }],
        ['a later run', { created_at: at(23) }],
    ])('leaves the question of %s alone', async (_what, over) => {
        const other = run(8, { status: 'awaiting_question', ...over })
        const asking = run(9)
        world([other, asking])
        await asks(asking)
        expect(other.status).toBe('awaiting_question')
    })

    it('leaves the calls of a webhook each to their own question', async () => {
        const calls = [run(8, { source: 'trigger' }), run(9, { source: 'trigger' })]
        world(calls)
        for (const each of calls) await asks(each)
        expect(statuses(calls)).toEqual(['awaiting_question', 'awaiting_question'])
    })

    it('keeps the question of a conversation someone wrote in', async () => {
        const runs = [run(8, { status: 'awaiting_question' }), run(9, { status: 'awaiting_question' }), run(10)]
        world(runs, { session_participants: [{ session_id: 'run-8', user_id: ANA }] })
        await asks(runs[2])
        expect(statuses(runs)).toEqual(['awaiting_question', 'idle', 'awaiting_question'])
    })

    it('puts hundreds of them to rest, a bounded number of ids per request', async () => {
        const earlier = Array.from({ length: 250 }, (_, index) => run(8, { id: `old-${index}`, engine_session_id: `engine-old-${index}`, status: 'awaiting_connector' }))
        const asking = run(9)
        const db = world([...earlier, asking])
        await asks(asking, 'connector', { services: [{ slug: 'notion' }] })
        expect(new Set(statuses(earlier))).toEqual(new Set(['idle']))
        const sizes = db.calls.filter(call => call.method === 'in' && ['id', 'session_id'].includes(String(call.args[0]))).map(call => (call.args[1] as unknown[]).length)
        expect(Math.max(...sizes)).toBeLessThanOrEqual(100)
    })
})

describe('a routine of the Chief of Staff that asks again', () => {
    const own = (hour: number, over: Row = {}) => run(hour, { agent_id: 'cos-1', owner_user_id: ANA, agent: { kind: 'foreman' }, ...over })

    it("replaces the member's earlier question, never another member's", async () => {
        const runs = [own(7, { owner_user_id: BEN, status: 'awaiting_question' }), own(8, { status: 'awaiting_question' }), own(9)]
        world(runs)
        await asks(runs[2])
        expect(statuses(runs)).toEqual(['awaiting_question', 'idle', 'awaiting_question'])
        expect(state.copied).toEqual(['run-9', 'run-8'])
    })

    it('leaves the check-ins alone: they share a name, not a subject', async () => {
        const runs = [own(8, { automation_name: 'Check-in', status: 'awaiting_question' }), own(9, { automation_name: 'Check-in' })]
        world(runs)
        await asks(runs[1])
        expect(statuses(runs)).toEqual(['awaiting_question', 'awaiting_question'])
    })

    it('still replaces the question of a coworker whose routine is named Check-in', async () => {
        const runs = [run(8, { automation_name: 'Check-in', status: 'awaiting_question' }), run(9, { automation_name: 'Check-in' })]
        world(runs)
        await asks(runs[1])
        expect(statuses(runs)).toEqual(['idle', 'awaiting_question'])
    })
})

describe('the same question asked in several conversations', () => {
    const chat = (hour: number, over: Row = {}) => run(hour, { source: 'dashboard', automation_name: null, status: 'awaiting_question', ...over })
    const asked = (session: Row, questions: string[], notified = session.created_at) => ({ agent_id: session.agent_id, engine_session_id: session.engine_session_id, kind: 'question', notified_at: notified, metadata: { input: { questions: questions.map(question => ({ question })) } } })
    const answer = serializeAnswers([{ question: 'Which list should I use?', answers: ['Customers'] }])
    const skipped = serializeAnswers([{ question: 'Which list should I use?', answers: [] }])
    const settle = () => new Promise(resolve => setTimeout(resolve, 0))
    const send = async (id: string, text: string | null) => {
        await recordMessageSent(id, { userId: ANA } as never, text)
        await settle()
    }

    it('is settled everywhere by one answer, case and spaces aside', async () => {
        const chats = [chat(8), chat(9), chat(10)]
        world(chats, { notifications: [asked(chats[0], ['Which list should I use?']), asked(chats[1], ['which list  should I use? ']), asked(chats[2], ['Which budget?'])] })
        await send('run-8', answer)
        expect(statuses(chats)).toEqual(['working', 'idle', 'awaiting_question'])
        expect(errors).not.toHaveBeenCalled()
    })

    it.each([['a message typed instead', 'Use the customers one'], ['the card closed', HITL_CANCELLED.question], ['every question skipped', skipped], ['an install guide', null]])('keeps the others waiting after %s', async (_what, text) => {
        const chats = [chat(8), chat(9)]
        world(chats, { notifications: chats.map(each => asked(each, ['Which list should I use?'])) })
        await send('run-8', text)
        expect(statuses(chats)).toEqual(['working', 'awaiting_question'])
    })

    it('tells apart two cards that only start with the same question', async () => {
        const chats = [chat(8), chat(9)]
        world(chats, { notifications: [asked(chats[0], ['Which list should I use?', 'When?']), asked(chats[1], ['Which list should I use?', 'Who signs?'])] })
        await send('run-8', answer)
        expect(chats[1].status).toBe('awaiting_question')
    })

    it('compares the last question of each conversation', async () => {
        const chats = [chat(8), chat(9)]
        world(chats, { notifications: [asked(chats[0], ['Which list should I use?']), asked(chats[1], ['Which list should I use?'], at(9)), asked(chats[1], ['Which budget?'], at(11))] })
        await send('run-8', answer)
        expect(chats[1].status).toBe('awaiting_question')
    })

    it('never takes two questions nobody can read for the same one', async () => {
        const chats = [chat(8), chat(9)]
        world(chats, { notifications: chats.map(each => ({ ...asked(each, []), metadata: null })) })
        await send('run-8', answer)
        expect(chats[1].status).toBe('awaiting_question')
    })

    it('answers for nobody else with the Chief of Staff', async () => {
        const chats = [ANA, BEN].map((owner_user_id, index) => chat(8 + index, { agent_id: 'cos-1', owner_user_id, agent: { kind: 'foreman' } }))
        world(chats, { notifications: chats.map(each => asked(each, ['Which list should I use?'])) })
        await send('run-8', answer)
        expect(chats[1].status).toBe('awaiting_question')
    })
})
