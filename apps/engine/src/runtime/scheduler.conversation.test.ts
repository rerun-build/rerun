import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-scheduler-conversation-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

type Outcome = { kind: 'done' | 'error' | 'cancelled'; awaitingHuman?: boolean }

const state = vi.hoisted(() => ({
    agents: {} as Record<string, { id: string; config: { enabled: boolean; kind?: string } }>,
    chats: {} as Record<string, { id: string; status: string }>,
    busyChats: new Set<string>(),
    dueAt: null as Date | null,
    sessions: 0,
    launchError: null as Error | null,
    sent: [] as Array<Record<string, unknown>>,
    runs: [] as Array<{ sessionId: string; message: string; trigger: unknown; runId: string; finish: (o: Outcome) => void }>,
    checkins: [] as Array<{ reason: string; slug?: string }>,
    markFired: vi.fn<(agentId: string, slug: string, at: string) => Promise<void>>(async () => {}),
    deleteFiredOneOff: vi.fn<(agentId: string, fired: { slug: string }, at: string) => Promise<boolean>>(async () => true),
}))

vi.mock('../checkins/run.js', () => ({
    PROMISE_DAILY_CAP: 3,
    promisesInLastDay: async () => 0,
    checkinInFlight: () => false,
    checkinsOn: async () => true,
    refuseLatchedCheckin: async () => {},
    startCheckin: async (reason: string, schedule?: { slug: string }) => {
        state.checkins.push({ reason, slug: schedule?.slug })
        return { runId: 'checkin-run', sessionId: 'checkin-session' }
    },
}))
vi.mock('../agents/availability.js', () => ({ automationModel: async () => ({ provider: 'openai', model: 'm' }) }))
vi.mock('../tools/builtin/computer.js', () => ({ offersComputer: () => false }))
vi.mock('../agents/registry.js', () => ({ getAgent: async (id: string) => state.agents[id] }))
vi.mock('../db/repos/sessions.js', () => ({
    createSession: async (_agentId: string, title: string, _origin: unknown, source: string) => ({ id: `sess-${++state.sessions}`, title, source }),
    getSession: async (_agentId: string, id: string) => state.chats[id],
    isArchived: (session: { status: string } | undefined) => session?.status === 'archived',
}))
vi.mock('./conversation-free.js', () => ({
    CONVERSATION_GIVE_UP_MS: 12 * 60 * 60 * 1000,
    conversationBusy: async (_agentId: string, sessionId: string) => state.busyChats.has(sessionId),
}))
vi.mock('../schedules/cron.js', () => ({ isDue: () => false, dueAt: () => state.dueAt }))
vi.mock('../schedules/loader.js', () => ({ listSchedules: async () => [], markFired: state.markFired, deleteFiredOneOff: state.deleteFiredOneOff }))
vi.mock('./notify.js', () => ({
    sendNotification: async (input: Record<string, unknown>) => {
        state.sent.push(input)
        return { delivered: true }
    },
}))
vi.mock('./headless-run.js', () => ({
    startHeadlessRun: async (_agent: unknown, sessionId: string, message: string, _override: unknown, trigger: unknown, opts: { runId?: string } = {}) => {
        if (state.launchError) throw state.launchError
        let finish!: (o: Outcome) => void
        const settled = new Promise<Outcome>(r => (finish = r))
        const runId = opts.runId ?? `run-${state.runs.length + 1}`
        state.runs.push({ sessionId, message, trigger, runId, finish })
        return { runId, settled }
    },
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { fireSchedule } = await import('./scheduler.js')
const { claimSession, releaseSession, sessionClaim, unregisterRunAbort } = await import('./run-control.js')
type Schedule = import('../schedules/loader.js').Schedule

function followUp(extra: Partial<Schedule> = {}): Schedule {
    return { slug: 'retest', name: 'Retest', description: '', enabled: true, cron: null, runAt: '2026-12-15T10:10:00.000Z', timezone: null, everyWeeks: null, weeksFrom: null, lastRunAt: null, countsFrom: null, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, checkIn: false, kind: 'instruction', script: null, conversationId: 'chat-1', body: 'Remind them to run the test again.', createdAt: '2026-12-15T10:00:00.000Z', ...extra }
}

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
}

beforeEach(() => {
    state.agents = { on: { id: 'on', config: { enabled: true } }, foreman: { id: 'foreman', config: { enabled: true, kind: 'foreman' } } }
    state.chats = { 'chat-1': { id: 'chat-1', status: 'open' } }
    state.busyChats = new Set()
    state.dueAt = null
    state.sessions = 0
    state.launchError = null
    state.sent = []
    state.checkins = []
    state.markFired.mockClear()
    state.deleteFiredOneOff.mockClear()
})

afterEach(async () => {
    for (const run of state.runs.splice(0)) {
        run.finish({ kind: 'done' })
        unregisterRunAbort(run.runId)
    }
    releaseSession('chat-turn')
    await flush()
})

describe('fireSchedule on a routine created from a chat (RER-1186)', () => {
    it('runs in that chat, opens no thread and announces none', async () => {
        const started = await fireSchedule('on', followUp())

        expect(started.sessionId).toBe('chat-1')
        expect(state.runs).toEqual([expect.objectContaining({ sessionId: 'chat-1', runId: started.runId, trigger: { source: 'schedule', slug: 'retest', name: 'Retest', inConversation: true, oneOff: true } })])
        expect(state.runs[0].message).toContain('<scheduled_run schedule="retest"')
        expect(state.sessions).toBe(0)
        expect(state.sent).toEqual([])
        expect(state.markFired).toHaveBeenCalledWith('on', 'retest', expect.any(String))
        expect(sessionClaim('chat-1')?.runId).toBe(started.runId)
    })

    // RER-1295: a recurring check may stay quiet when it finds nothing new; a one-off reminder always writes.
    it('lets only a recurring routine stay quiet in that chat', async () => {
        await fireSchedule('on', followUp({ runAt: null, cron: '*/10 * * * *' }))
        expect(state.runs[0].trigger).toEqual({ source: 'schedule', slug: 'retest', name: 'Retest', inConversation: true })
    })

    it('stays due while the chat is busy, then runs there once it is free', async () => {
        state.busyChats.add('chat-1')
        await expect(fireSchedule('on', followUp())).rejects.toMatchObject({ code: 'conversation_busy' })
        expect(state.markFired).not.toHaveBeenCalled()
        expect(state.runs).toEqual([])

        state.busyChats.clear()
        expect((await fireSchedule('on', followUp())).sessionId).toBe('chat-1')
    })

    it('stays due when a chat message took the conversation first', async () => {
        claimSession('chat-1', 'chat-turn')
        await expect(fireSchedule('on', followUp())).rejects.toMatchObject({ code: 'conversation_busy' })
        expect(state.markFired).not.toHaveBeenCalled()
    })

    it('opens a thread of its own once the chat is archived or deleted', async () => {
        state.chats['chat-1'].status = 'archived'
        expect((await fireSchedule('on', followUp())).sessionId).toBe('sess-1')
        delete state.chats['chat-1']
        expect((await fireSchedule('on', followUp({ slug: 'other' }))).sessionId).toBe('sess-2')
        expect(state.sent.map(sent => sent.event)).toEqual(['agent.session.created', 'agent.session.created'])
        expect(state.runs.map(run => run.trigger)).toEqual([
            { source: 'schedule', slug: 'retest', name: 'Retest' },
            { source: 'schedule', slug: 'other', name: 'Retest' },
        ])
    })

    // RER-1368: the thread of a check-in someone answered in is a conversation like any chat.
    it('answers in the thread of a check-in of the Chief of Staff someone wrote in', async () => {
        state.chats['checkin-thread'] = { id: 'checkin-thread', status: 'open' }
        const started = await fireSchedule('foreman', followUp({ checkIn: true, conversationId: 'checkin-thread' }))
        expect(started.sessionId).toBe('checkin-thread')
        expect(state.checkins).toEqual([])
        expect(state.runs[0].trigger).toMatchObject({ inConversation: true })
    })

    it('stops waiting for a chat busy for more than 12 hours', async () => {
        state.busyChats.add('chat-1')
        state.dueAt = new Date(Date.now() - 13 * 60 * 60 * 1000)
        expect((await fireSchedule('on', followUp())).sessionId).toBe('sess-1')
    })

    it('still runs in a free chat when the routine is more than 12 hours late', async () => {
        state.dueAt = new Date(Date.now() - 13 * 60 * 60 * 1000)
        expect((await fireSchedule('on', followUp())).sessionId).toBe('chat-1')
        expect(state.sessions).toBe(0)
    })

    it('runs now in a thread of its own when the chat is busy', async () => {
        state.busyChats.add('chat-1')
        expect((await fireSchedule('on', followUp(), { manual: true })).sessionId).toBe('sess-1')
        claimSession('chat-1', 'chat-turn')
        state.busyChats.clear()
        expect((await fireSchedule('on', followUp({ slug: 'other' }), { manual: true })).sessionId).toBe('sess-2')
    })

    it('gives the chat back when the run cannot start', async () => {
        state.launchError = new Error('boom')
        await expect(fireSchedule('on', followUp())).rejects.toThrow('boom')
        expect(sessionClaim('chat-1')).toBeNull()
    })

    it('still deletes a one-off once its run there is done', async () => {
        await fireSchedule('on', followUp())
        state.runs[0].finish({ kind: 'done' })
        await flush()
        expect(state.deleteFiredOneOff).toHaveBeenCalledWith('on', followUp(), expect.any(String))
    })

    it('answers in the chat of the Chief of Staff instead of checking in', async () => {
        expect((await fireSchedule('foreman', followUp({ checkIn: true }))).sessionId).toBe('chat-1')
        expect(state.checkins).toEqual([])
        state.chats['chat-1'].status = 'archived'
        await fireSchedule('foreman', followUp({ slug: 'promise', checkIn: true }))
        expect(state.checkins).toEqual([{ reason: 'promise', slug: 'promise' }])
    })
})
