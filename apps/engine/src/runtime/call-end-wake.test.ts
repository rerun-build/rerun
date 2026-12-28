import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-callend-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeAll, beforeEach, vi } = await import('vitest')
const { parseCallEnd } = await import('@rerun/contracts')

const existing = new Set(['caller', 'callee'])
vi.doMock('../agents/loader.js', async () => {
    const original = await vi.importActual<typeof import('../agents/loader.js')>('../agents/loader.js')
    return { ...original, agentExists: (id: string) => existing.has(id) }
})
vi.doMock('../agents/registry.js', () => ({
    getAgent: async (id: string) => ({ id, config: { name: id === 'caller' ? 'Sales Head' : 'Enrich and Sync', enabled: true } }),
}))

const { migrate } = await import('../db/migrate.js')
const { createSession, setSessionArchived } = await import('../db/repos/sessions.js')
const { appendMessage } = await import('../db/repos/messages.js')
const { setRunContext, startRun } = await import('../db/repos/runs.js')
const { wakeCallerOnCallEnd } = await import('./call-end-wake.js')
const { claimSession, releaseSession, sessionClaim } = await import('./run-control.js')
import type { RunTrigger } from './context.js'
import type { RunOutcome } from './loop.js'

type Started = { agentId: string; sessionId: string; message: string; trigger: RunTrigger; claimed: boolean }
let started: Started[] = []
// A real run frees the conversation once it settles, and its row carries the end it reports (`preparation.ts`).
const start = (async (agent: { id: string }, sessionId: string, message: string, _override: unknown, trigger: RunTrigger, opts: { runId: string }) => {
    started.push({ agentId: agent.id, sessionId, message, trigger, claimed: sessionClaim(sessionId)?.runId === opts.runId })
    await startRun(agent.id, sessionId, opts.runId)
    await setRunContext(agent.id, opts.runId, { provider: 'claude', model: 'claude-opus-5-5', triggerSource: trigger.source, triggerSlug: trigger.source === 'call_end' ? (trigger.endKey ?? null) : null })
    await appendMessage(agent.id, sessionId, { role: 'user', content: [{ type: 'text', text: message }] })
    releaseSession(opts.runId)
    return {}
}) as never

const dispatched = (waiting = false): Extract<RunTrigger, { source: 'chat' }> => ({ source: 'chat', callableAgentIds: ['callee', 'other'], permissions: ['coworkers.use'], hubToken: 'signed-for-ana', calledBy: { id: 'caller', name: 'Sales Head', waiting, chain: ['caller'], reply: false } })
const byPerson: RunTrigger = { source: 'chat', author: { id: 'member-1', name: 'Ana' } }
const failed: RunOutcome = { kind: 'error', error: 'AI_APICallError: This request requires more credits' }
const done: RunOutcome = { kind: 'done' }

async function aCall(): Promise<{ callerSession: string; callSession: string }> {
    const callerSession = await createSession('caller', 'Ruling LG-13DEC-R8')
    const callSession = await createSession('callee', 'from Sales Head: close the monitor', { originAgentId: 'caller', originSessionId: callerSession.id }, 'agent')
    await appendMessage('callee', callSession.id, { role: 'user', content: 'Close the Fuse signal monitor now.' })
    return { callerSession: callerSession.id, callSession: callSession.id }
}

async function askedACard(callSession: string): Promise<void> {
    await appendMessage('callee', callSession, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'card-1', toolName: 'ask_user', input: { question: 'Close it for good?' } }] })
    await appendMessage('callee', callSession, { role: 'user', content: 'Yes, close it.' })
}

const end = (sessionId: string,trigger: RunTrigger, outcome: RunOutcome, text?: string) => ({ agentId: 'callee', agentName: 'Enrich and Sync', sessionId, trigger, outcome, text })

beforeAll(async () => {
    await migrate()
})

beforeEach(() => {
    started = []
    existing.add('caller')
})

describe('the end of a call between coworkers', () => {
    it('wakes the coworker that sent a task without waiting, in its own conversation, when that task fails', async () => {
        const { callerSession, callSession } = await aCall()
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })

        expect(started).toHaveLength(1)
        expect(started[0]).toMatchObject({ agentId: 'caller', sessionId: callerSession, claimed: true, trigger: { source: 'call_end', coworker: 'callee', callSessionId: callSession, failed: true, chain: ['caller', 'callee'], callableAgentIds: ['callee', 'other'], permissions: ['coworkers.use'] } })
        expect(started[0].trigger).not.toHaveProperty('hubToken')
        const block = parseCallEnd(started[0].message)
        expect(block).toMatchObject({ coworker: 'Enrich and Sync', callSessionId: callSession, state: 'failed' })
        expect(block?.report).toContain('requires more credits')
        expect(block?.report).toContain('Close the Fuse signal monitor now.')
    })

    // RER-1645: every call of one conversation carries on the same thread.
    it('wakes the caller again when a later call in the same thread fails, quoting that call', async () => {
        const { callerSession, callSession } = await aCall()
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })
        await appendMessage('callee', callSession, { role: 'user', content: 'Archive the Fuse dashboards too.' })
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })

        expect(started.map(run => run.sessionId)).toEqual([callerSession, callerSession])
        expect(parseCallEnd(started[1].message)?.report).toContain('Archive the Fuse dashboards too.')
        expect(parseCallEnd(started[1].message)?.report).not.toContain('Close the Fuse signal monitor now.')
    })

    it('delivers both failures of one thread when the second ends while the first still waits for the caller', async () => {
        const { callerSession, callSession } = await aCall()
        const busy = 'caller-busy-two-calls'
        claimSession(callerSession, busy)
        const endedAt = new Date().toISOString()
        await new Promise(done => setTimeout(done, 2))
        const first = wakeCallerOnCallEnd({ ...end(callSession, dispatched(), failed), endedAt }, { start, pollMs: 1 })
        // The call queued behind the first lands in the thread the moment its run let it go.
        await appendMessage('callee', callSession, { role: 'user', content: 'Archive the Fuse dashboards too.' })
        const second = wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })
        releaseSession(busy)
        await Promise.all([first, second])

        expect(started).toHaveLength(2)
        expect(started.map(run => parseCallEnd(run.message)?.report.includes('Archive the Fuse dashboards too.')).sort()).toEqual([false, true])
    })

    it('quotes what the caller sent, never the answer the person gave to a card', async () => {
        const { callSession } = await aCall()
        await appendMessage('callee', callSession, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'card-2', toolName: 'ask_user', input: { question: 'Close it for good?' } }] })
        await appendMessage('callee', callSession, { role: 'user', content: 'Yes, and wipe the history.' }, { id: 'member-1', name: 'Ana' })
        await wakeCallerOnCallEnd(end(callSession, byPerson, failed), { start, pollMs: 1 })

        const report = parseCallEnd(started[0].message)?.report
        expect(report).toContain('Close the Fuse signal monitor now.')
        expect(report).not.toContain('wipe the history')
    })

    // RER-1707: the wake runs in the caller's conversation, so it keeps the setup private as that chat did.
    it('keeps the setup private on waking where the call did, and only then', async () => {
        const hidden = await aCall()
        await wakeCallerOnCallEnd(end(hidden.callSession, { ...dispatched(), privateSetup: true }, failed), { start, pollMs: 1 })
        expect(started[0].trigger).toMatchObject({ source: 'call_end', privateSetup: true })
        started = []
        const open = await aCall()
        await wakeCallerOnCallEnd(end(open.callSession, dispatched(), failed), { start, pollMs: 1 })
        expect(started[0].trigger).not.toHaveProperty('privateSetup')
    })

    it('leaves alone a caller that waited for the answer, and a call that went through', async () => {
        const { callSession } = await aCall()
        await wakeCallerOnCallEnd(end(callSession, dispatched(true), failed), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, dispatched(), done, 'Closed.'), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, dispatched(), { kind: 'cancelled' }), { start, pollMs: 1 })
        expect(started).toHaveLength(0)
    })

    it('hands the caller the answer once the person answered what the called coworker asked, and only once', async () => {
        const { callerSession, callSession } = await aCall()
        await askedACard(callSession)
        await wakeCallerOnCallEnd(end(callSession, byPerson, done, 'Monitor closed, 0 credits spent.'), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, byPerson, done, 'Anything else?'), { start, pollMs: 1 })

        expect(started).toHaveLength(1)
        expect(started[0]).toMatchObject({ sessionId: callerSession, trigger: { source: 'call_end', failed: false } })
        expect(parseCallEnd(started[0].message)).toMatchObject({ state: 'answered', report: expect.stringContaining('Monitor closed, 0 credits spent.') })
        expect(started[0].trigger).not.toHaveProperty('chain')
    })

    it('says nothing when the person wrote in the call without a card to answer', async () => {
        const { callSession } = await aCall()
        await appendMessage('callee', callSession, { role: 'assistant', content: 'Closed.' })
        await appendMessage('callee', callSession, { role: 'user', content: 'Thanks, and the other one?' })
        await wakeCallerOnCallEnd(end(callSession, byPerson, done, 'Which one?'), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, byPerson, failed), { start, pollMs: 1 })
        expect(started).toHaveLength(0)
    })

    it('waits for the run in flight in the caller conversation, and starts nothing beside it', async () => {
        const { callerSession, callSession } = await aCall()
        claimSession(callerSession, 'run-in-flight')
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1, giveUpMs: 30 })
        expect(started).toHaveLength(0)
        expect(sessionClaim(callerSession)?.runId).toBe('run-in-flight')

        releaseSession('run-in-flight')
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })
        expect(started).toHaveLength(1)
        expect(started[0].claimed).toBe(true)
    })

    it('frees the caller conversation when it ends up waking nobody', async () => {
        const { callerSession, callSession } = await aCall()
        await setSessionArchived('caller', callerSession, true)
        await wakeCallerOnCallEnd(end(callSession, dispatched(), failed), { start, pollMs: 1 })
        expect(sessionClaim(callerSession)).toBeNull()
    })

    it('says nothing for a reply, for a run nobody started by hand, nor outside a call', async () => {
        const { callSession } = await aCall()
        const reply: RunTrigger = { source: 'chat', calledBy: { id: 'caller', name: 'Sales Head', waiting: false, chain: ['caller'], reply: true } }
        await wakeCallerOnCallEnd(end(callSession, reply, failed), { start, pollMs: 1 })
        await wakeCallerOnCallEnd(end(callSession, { source: 'schedule', slug: 'daily', name: 'Daily' }, failed), { start, pollMs: 1 })
        const ownConversation = await createSession('callee', 'Hello')
        await wakeCallerOnCallEnd(end(ownConversation.id, byPerson, failed), { start, pollMs: 1 })
        expect(started).toHaveLength(0)
    })

    it('wakes nobody once the caller is deleted or its conversation archived', async () => {
        const archived = await aCall()
        await setSessionArchived('caller', archived.callerSession, true)
        await wakeCallerOnCallEnd(end(archived.callSession, dispatched(), failed), { start, pollMs: 1 })

        const gone = await aCall()
        existing.delete('caller')
        await wakeCallerOnCallEnd(end(gone.callSession, dispatched(), failed), { start, pollMs: 1 })
        expect(started).toHaveLength(0)
    })
})
