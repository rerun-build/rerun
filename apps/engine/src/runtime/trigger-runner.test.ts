import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-trigger-runner-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

type Outcome = { kind: 'done' | 'error' | 'cancelled'; error?: string }

const state = vi.hoisted(() => ({
    agents: {} as Record<string, { id: string; config: { enabled: boolean } }>,
    provider: 'rerun' as string,
    connectionId: undefined as string | undefined,
    sent: [] as Array<Record<string, unknown>>,
    sessions: [] as Array<{ agentId: string; title: string; source: string }>,
    archived: new Set<string>(),
    runs: [] as Array<{ agentId: string; sessionId: string; message: string; override: unknown; trigger: unknown; runId: string; finish: (o: Outcome) => void }>,
    markFired: vi.fn(async (_agentId: string, _slug: string, _at: string) => {}),
    triggers: {} as Record<string, { slug: string; enabled: boolean; model: string | null }>,
    deleted: new Set<string>(),
    sessionReads: 0,
}))

vi.mock('../agents/availability.js', () => ({
    automationModel: async (_agent: unknown, automation: { model?: string | null }) => ({ provider: state.provider, model: automation.model ?? 'm', ...(state.connectionId ? { connectionId: state.connectionId } : {}) }),
}))
vi.mock('../agents/loader.js', () => ({
    agentExists: (id: string) => !state.deleted.has(id),
}))
vi.mock('../agents/registry.js', () => ({
    getAgent: async (id: string) => state.agents[id],
}))
vi.mock('../db/repos/sessions.js', () => ({
    createSession: async (agentId: string, title: string, _origin: unknown, source: string) => {
        state.sessions.push({ agentId, title, source })
        return { id: `sess-${state.sessions.length}` }
    },
    getSession: async (_agentId: string, id: string) => {
        state.sessionReads++
        const n = Number(id.replace('sess-', ''))
        return n >= 1 && n <= state.sessions.length ? { id, status: state.archived.has(id) ? 'archived' : 'open' } : undefined
    },
    isArchived: (session: { status: string } | undefined) => session?.status === 'archived',
}))
vi.mock('../triggers/loader.js', () => ({
    markFired: state.markFired,
    triggerExists: (_agentId: string, slug: string) => slug in state.triggers,
    readTrigger: async (_agentId: string, slug: string) => state.triggers[slug],
}))
vi.mock('./notify.js', () => ({
    sendNotification: async (input: Record<string, unknown>) => {
        state.sent.push(input)
        return { delivered: true }
    },
}))
vi.mock('./headless-run.js', () => ({
    startHeadlessRun: async (agent: { id: string }, sessionId: string, message: string, override: unknown, trigger: unknown, opts: { runId?: string } = {}) => {
        let finish!: (o: Outcome) => void
        const settled = new Promise<Outcome>(r => (finish = r))
        const runId = opts.runId ?? `run-${state.runs.length + 1}`
        state.runs.push({ agentId: agent.id, sessionId, message, override, trigger, runId, finish })
        return { runId, settled }
    },
}))

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { fireTrigger } = await import('./trigger-runner.js')
const { claimSession, releaseSession, sessionClaim } = await import('./run-control.js')
const { armBudgetLatch, clearBudgetLatch } = await import('./budget-latch.js')
const { armPlanLimitLatch, clearPlanLimitLatch } = await import('../connections/plan-limits.js')
const { logger } = await import('../lib/logger.js')
type Trigger = import('../triggers/loader.js').Trigger

const hook: Trigger = { slug: 'inbound', name: 'Inbound mail', description: '', enabled: true, token: 't', methods: ['POST'], lastFiredAt: null, fireCount: 0, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, verification: null, trusted: false, deliveryHeader: null, conversationKey: null, managedBy: null, messages: null, body: '', createdAt: '2026-01-01T00:00:00.000Z' }

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
}

beforeEach(() => {
    state.agents = { on: { id: 'on', config: { enabled: true } }, off: { id: 'off', config: { enabled: false } } }
    state.provider = 'rerun'
    state.connectionId = undefined
})

afterEach(() => {
    for (const run of state.runs) releaseSession(run.runId)
    state.archived.clear()
    state.deleted.clear()
    state.triggers = {}
    state.runs = []
    state.sent = []
    state.sessions = []
    state.markFired.mockReset()
    clearBudgetLatch()
    clearPlanLimitLatch('claude-sub')
    vi.restoreAllMocks()
})

describe('fireTrigger', () => {
    it('refuses a switched-off agent with a 403', async () => {
        await expect(fireTrigger('off', hook, 'hi')).rejects.toMatchObject({ status: 403 })
        expect(state.runs).toHaveLength(0)
    })

    it('refuses a managed-model run while the budget latch is armed', async () => {
        armBudgetLatch()

        await expect(fireTrigger('on', hook, 'hi')).rejects.toMatchObject({ status: 402 })
        expect(state.sessions).toHaveLength(0)
        expect(state.markFired).not.toHaveBeenCalled()
    })

    it('still fires an agent on its own key while the latch is armed', async () => {
        armBudgetLatch()
        state.provider = 'anthropic'

        await fireTrigger('on', hook, 'hi')

        expect(state.runs).toHaveLength(1)
    })

    it('starts on a spent subscription with no backup free: the run waits for the plan, the call is not lost', async () => {
        state.provider = 'claude'
        state.connectionId = 'claude-sub'
        armPlanLimitLatch('claude-sub')

        const fired = await fireTrigger('on', hook, 'hi')

        expect(fired).toEqual({ runId: 'run-1', sessionId: 'sess-1' })
        expect(state.runs.map(r => r.message)).toEqual(['hi'])
        expect(state.runs[0]!.trigger).toMatchObject({ source: 'trigger', slug: 'inbound' })
        expect(state.markFired).toHaveBeenCalledOnce()
    })

    it('carries a call asked to only read into its run, and no other', async () => {
        const call = { token: 't', method: 'POST' as const, query: '', contentType: 'application/json', body: '{}', bodyBytes: 2, headers: {} }
        await fireTrigger('on', hook, 'mail', { ...call, readOnly: true })
        await fireTrigger('on', hook, 'mail', call)

        expect(state.runs.map(r => r.trigger)).toEqual([
            { source: 'trigger', slug: 'inbound', name: 'Inbound mail', readOnly: true },
            { source: 'trigger', slug: 'inbound', name: 'Inbound mail' },
        ])
    })

    it('opens a trigger session, announces it and runs the given message', async () => {
        const started = await fireTrigger('on', hook, 'payload: {"id":1}')

        expect(state.sessions).toEqual([{ agentId: 'on', title: 'trigger: inbound', source: 'trigger' }])
        expect(state.sent).toEqual([
            { event: 'agent.session.created', kind: 'info', agentId: 'on', sessionId: started.sessionId, runId: null, message: 'Triggered run: Inbound mail', title: 'Inbound mail', source: 'trigger' },
        ])
        expect(state.markFired).toHaveBeenCalledWith('on', 'inbound', expect.any(String))
        expect(state.runs[0]).toMatchObject({ sessionId: started.sessionId, message: 'payload: {"id":1}', override: { provider: 'rerun', model: 'm' }, trigger: { source: 'trigger', slug: 'inbound', name: 'Inbound mail' } })
        expect(started.runId).toBe(state.runs[0].runId)
    })

    it('starts one run per call, even while the previous one is still going', async () => {
        const first = await fireTrigger('on', hook, 'one')
        const second = await fireTrigger('on', hook, 'two')

        expect(first.runId).not.toBe(second.runId)
        expect(first.sessionId).not.toBe(second.sessionId)
        expect(state.runs.map(r => r.message)).toEqual(['one', 'two'])
    })

    it('runs anyway when stamping the trigger fails', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never)
        state.markFired.mockRejectedValueOnce(new Error('disk full'))

        await fireTrigger('on', hook, 'hi')
        await flush()

        expect(state.runs).toHaveLength(1)
        expect(warn).toHaveBeenCalledWith({ agent: 'on', trigger: 'inbound', err: expect.objectContaining({ message: 'disk full' }) }, 'markFired failed')
    })

    it('logs a run that ends in error', async () => {
        const errors = vi.spyOn(logger, 'error').mockImplementation(() => undefined as never)
        await fireTrigger('on', hook, 'hi')

        state.runs[0].finish({ kind: 'error', error: 'model refused' })
        await flush()

        expect(errors).toHaveBeenCalledWith({ agent: 'on', trigger: 'inbound', err: 'model refused' }, 'triggered run failed')
    })
})

describe('fireTrigger with a conversation key', () => {
    const issues: Trigger = { ...hook, slug: 'github-issues', name: 'GitHub issues', conversationKey: '{repository.full_name}#{issue.number|pull_request.number}' }
    const wait = { pollMs: 5, giveUpMs: 2_000 }
    const call = (repo: string, number: number, action = 'opened') => ({ token: 't', method: 'POST' as const, query: '', contentType: 'application/json', body: JSON.stringify({ action, repository: { full_name: repo }, issue: { number } }), bodyBytes: 0, headers: {} })
    const until = async (done: () => boolean) => {
        for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 5))
    }
    let repo = 0
    const nextRepo = () => `acme/repo-${++repo}`

    beforeEach(() => {
        state.triggers[issues.slug] = issues
    })

    it('runs every call of one issue in one conversation titled by the key, announced once', async () => {
        const name = nextRepo()
        const first = await fireTrigger('on', issues, 'opened', call(name, 12), wait)
        state.runs[0]!.finish({ kind: 'done' })
        releaseSession(first.runId)
        const second = await fireTrigger('on', issues, 'commented', call(name, 12, 'created'), wait)

        expect(state.sessions).toEqual([{ agentId: 'on', title: `${name}#12`, source: 'trigger' }])
        expect(state.sent).toHaveLength(1)
        expect(second).toEqual({ runId: expect.any(String), sessionId: first.sessionId })
        expect(second.runId).not.toBe(first.runId)
        expect(state.runs.map(r => [r.sessionId, r.message])).toEqual([
            [first.sessionId, 'opened'],
            [first.sessionId, 'commented'],
        ])
    })

    it('keeps a call asked to only read read-only when it runs in its conversation', async () => {
        await fireTrigger('on', issues, 'opened', { ...call(nextRepo(), 3), readOnly: true }, wait)

        expect(state.runs[0]!.trigger).toMatchObject({ source: 'trigger', readOnly: true })
    })

    it('keeps the same number in another repository apart', async () => {
        const a = await fireTrigger('on', issues, 'a', call(nextRepo(), 7), wait)
        const b = await fireTrigger('on', issues, 'b', call(nextRepo(), 7), wait)

        expect(a.sessionId).not.toBe(b.sessionId)
    })

    it('opens a fresh conversation, as without a key, when the payload lacks a field of the key', async () => {
        const fired = await fireTrigger('on', issues, 'push', { ...call('x', 1), body: JSON.stringify({ ref: 'main' }) }, wait)

        expect(state.sessions).toEqual([{ agentId: 'on', title: 'trigger: github-issues', source: 'trigger' }])
        expect(fired).toEqual({ runId: 'run-1', sessionId: 'sess-1' })
    })

    it('queues a call behind the run of its conversation, then runs it there in order', async () => {
        const name = nextRepo()
        const first = await fireTrigger('on', issues, 'one', call(name, 3), wait)
        const second = await fireTrigger('on', issues, 'two', call(name, 3), wait)
        const third = await fireTrigger('on', issues, 'three', call(name, 3), wait)

        expect(second).toMatchObject({ sessionId: first.sessionId, queued: true })
        expect(third).toMatchObject({ sessionId: first.sessionId, queued: true })
        expect(state.runs.map(r => r.message)).toEqual(['one'])

        state.runs[0]!.finish({ kind: 'done' })
        releaseSession(first.runId)
        await until(() => state.runs.length === 2)
        expect(state.runs[1]).toMatchObject({ message: 'two', runId: second.runId, sessionId: first.sessionId })
        expect(sessionClaim(first.sessionId)?.runId).toBe(second.runId)

        releaseSession(second.runId)
        await until(() => state.runs.length === 3)
        expect(state.runs.map(r => r.message)).toEqual(['one', 'two', 'three'])
    })

    it('waits for a chat run holding the conversation', async () => {
        const name = nextRepo()
        const first = await fireTrigger('on', issues, 'one', call(name, 4), wait)
        releaseSession(first.runId)
        expect(claimSession(first.sessionId, 'chat-run')).toBeNull()

        const second = await fireTrigger('on', issues, 'two', call(name, 4), wait)
        expect(second.queued).toBe(true)
        expect(state.runs).toHaveLength(1)

        releaseSession('chat-run')
        await until(() => state.runs.length === 2)
        expect(state.runs[1]).toMatchObject({ message: 'two', sessionId: first.sessionId })
    })

    it('opens a new conversation for a key whose conversation was archived', async () => {
        const name = nextRepo()
        const first = await fireTrigger('on', issues, 'one', call(name, 5), wait)
        releaseSession(first.runId)
        state.archived.add(first.sessionId)

        const second = await fireTrigger('on', issues, 'two', call(name, 5), wait)

        expect(second.sessionId).not.toBe(first.sessionId)
        expect(state.sessions.map(s => s.title)).toEqual([`${name}#5`, `${name}#5`])
    })

    const settle = () => new Promise(r => setTimeout(r, 60))

    // The first call holds the conversation, the second waits behind it, `change` happens meanwhile.
    async function queueBehindARun(change: () => void) {
        const name = nextRepo()
        const first = await fireTrigger('on', issues, 'one', call(name, 6), wait)
        const second = await fireTrigger('on', issues, 'two', call(name, 6), wait)
        expect(second.queued).toBe(true)
        change()
        releaseSession(first.runId)
        await settle()
        return { first, second }
    }

    it('drops a queued call when the coworker was switched off meanwhile, and frees the conversation', async () => {
        const { first } = await queueBehindARun(() => (state.agents.on = { id: 'on', config: { enabled: false } }))

        expect(state.runs.map(r => r.message)).toEqual(['one'])
        expect(claimSession(first.sessionId, 'probe')).toBeNull()
        releaseSession('probe')
    })

    it.each([
        ['switched off', () => (state.triggers[issues.slug] = { ...issues, enabled: false })],
        ['deleted', () => delete state.triggers[issues.slug]],
    ])('drops a queued call when its trigger was %s meanwhile', async (_, change) => {
        await queueBehindARun(change)

        expect(state.runs.map(r => r.message)).toEqual(['one'])
    })

    it('starts a queued call on the model its trigger has when it starts', async () => {
        await queueBehindARun(() => (state.triggers[issues.slug] = { ...issues, model: 'newer' }))

        expect(state.runs[1]).toMatchObject({ message: 'two', override: { model: 'newer' } })
    })

    it('drops a queued call of a deleted coworker without reading its conversation again', async () => {
        let readsBefore = 0
        await queueBehindARun(() => {
            state.deleted.add('on')
            readsBefore = state.sessionReads
        })

        expect(state.runs.map(r => r.message)).toEqual(['one'])
        expect(state.sessionReads).toBe(readsBefore)
    })

    it('gives up on every queued call at its own deadline, counted from its arrival', async () => {
        const dropped = vi.spyOn(logger, 'warn')
        const short = { pollMs: 5, giveUpMs: 100 }
        const name = nextRepo()
        const startedAt = Date.now()
        await fireTrigger('on', issues, 'one', call(name, 8), short)
        await fireTrigger('on', issues, 'two', call(name, 8), short)
        await fireTrigger('on', issues, 'three', call(name, 8), short)

        const givenUp = () => dropped.mock.calls.filter(([, message]) => message === 'queued triggered run dropped: the conversation stayed busy').length
        await until(() => givenUp() === 2)

        expect(givenUp()).toBe(2)
        expect(Date.now() - startedAt).toBeLessThan(180)
        expect(state.runs.map(r => r.message)).toEqual(['one'])
    })
})
