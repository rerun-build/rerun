import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RunTrigger } from './context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-person-wakes-'))
process.env.RERUN_API_KEY = 'box-key'
const turns = await vi.hoisted(async () => (await import('./__fixtures__/backup-turns.js')).createBackupTurns())
vi.mock('./notify.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).notifyMock(await importOriginal<typeof import('./notify.js')>(), turns))
vi.mock('../tools/registry.js', async () => (await import('./__fixtures__/backup-turns.js')).toolsRegistryMock(turns))
vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/backup-turns.js')).providersMock(await importOriginal<typeof import('../agents/providers.js')>(), turns))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { appendMessage } = await import('../db/repos/messages.js')
const { listDueLimitResumes } = await import('../db/repos/limit-resumes.js')
const { insertMeeting } = await import('../db/repos/meetings.js')
const { wakeOnEnd } = await import('../meetings/wake.js')
const { resumeDueRuns } = await import('./limit-resume.js')
const { runAgent } = await import('./loop.js')
const { wakeCallerOnCallEnd } = await import('./call-end-wake.js')
const { hubCallerHeaders } = await import('./hub-fetch.js')
const { releaseSession, sessionClaim } = await import('./run-control.js')
const { BACKUP_AGENT_ID: id, setUpBackupAgent } = await import('./__fixtures__/backup-agent.js')
const { NO_ACCESS, personHub } = await import('./__fixtures__/person-hub.js')
const { FOREMAN_HUB_TOKEN_HEADER, RUN_PERSON_HEADER } = await import('@rerun/contracts')

const then = { callableAgentIds: ['callee', 'other'], permissions: ['coworkers.use', 'publishing.workspace'], brainReader: { id: 'member-b', all: true, boxes: 'all' as const } }
const now = { callableAgentIds: ['callee'], permissions: ['coworkers.use'], brainReader: { id: 'member-b', all: false, boxes: ['box-1'] } }
const chat: RunTrigger = { source: 'chat', author: { id: 'member-b', name: 'Bea' }, ...then, hubToken: 'signed-for-b' }
const inAnHour = () => new Date(Date.now() + 60 * 60_000)

let primary: string
let hub: ReturnType<typeof personHub>
let started: RunTrigger[]
const start = (async (_agent: unknown, _session: string, _message: string, _override: unknown, trigger: RunTrigger, opts: { runId: string }) => {
    started.push(trigger)
    releaseSession(opts.runId)
    return {}
}) as never

beforeAll(async () => {
    ;({ primary } = await setUpBackupAgent())
})
beforeEach(() => {
    hub = personHub()
    started = []
    turns.sent.length = 0
    turns.answers.clear()
})
afterEach(() => hub.off())

describe('a turn that waited for its plan to come back', () => {
    async function paused(trigger: RunTrigger = chat): Promise<string> {
        turns.answers.set(primary, 'limit')
        const session = await createSession(id, 'draft the report')
        await (await runAgent(await getAgent(id), session.id, 'draft the report', undefined, undefined, undefined, trigger)).settled
        return session.id
    }

    it('carries on with what its person may do now', async () => {
        await paused()
        hub.answer = { computer: true, run: now }
        await resumeDueRuns(id, start, inAnHour())
        expect(started).toEqual([expect.objectContaining({ source: 'chat', ...now })])
        expect(started[0]).not.toHaveProperty('hubToken')
    })

    it('ends for good, and says so in the conversation, once its person has no access', async () => {
        const sessionId = await paused()
        turns.sent.length = 0
        hub.answer = NO_ACCESS
        await resumeDueRuns(id, start, inAnHour())
        expect(started).toEqual([])
        expect(await listDueLimitResumes(id, inAnHour().toISOString())).toEqual([])
        expect(turns.sent).toContainEqual(expect.objectContaining({ kind: 'error', sessionId }))
        expect(sessionClaim(sessionId)).toBeNull()
    })

    it('keeps waiting while the hub does not answer', async () => {
        const sessionId = await paused()
        hub.answer = 'silent'
        await resumeDueRuns(id, start, inAnHour())
        expect(started).toEqual([])
        expect(await listDueLimitResumes(id, inAnHour().toISOString())).toEqual([expect.objectContaining({ sessionId })])
        hub.answer = { computer: true, run: now }
        await resumeDueRuns(id, start, inAnHour())
        expect(started).toHaveLength(1)
    })

    it('asks nothing for a routine, which nobody is behind', async () => {
        await paused({ source: 'schedule', slug: 'weekly', name: 'Weekly' })
        await resumeDueRuns(id, start, inAnHour())
        expect(started).toEqual([{ source: 'schedule', slug: 'weekly', name: 'Weekly' }])
        expect(hub.asked).toEqual([])
    })
})

describe('the end of a call between coworkers', () => {
    async function callFails(giveUpMs?: number): Promise<string> {
        const caller = await createSession(id, 'the work')
        const call = await createSession('callee', 'from backup', { originAgentId: id, originSessionId: caller.id }, 'agent')
        await appendMessage('callee', call.id, { role: 'user', content: 'Do your part.' })
        await wakeCallerOnCallEnd({ agentId: 'callee', agentName: 'Callee', sessionId: call.id, trigger: { source: 'chat', ...then, calledBy: { id, name: 'backup', waiting: false, chain: [id], reply: false } }, outcome: { kind: 'error', error: 'boom' } }, { start, pollMs: 1, ...(giveUpMs === undefined ? {} : { giveUpMs }) })
        return caller.id
    }

    it('wakes the caller with what the person may do now', async () => {
        hub.answer = { computer: true, run: now }
        await callFails()
        expect(started).toEqual([expect.objectContaining({ source: 'call_end', ...now })])
        expect(hub.asked).toEqual([{ personId: 'member-b', agentId: id }])
    })

    it('wakes nobody once the person has no access', async () => {
        const sessionId = await callFails()
        expect(started).toEqual([])
        expect(sessionClaim(sessionId)).toBeNull()
    })

    it('waits for the hub to answer, and never starts on what was read before', async () => {
        hub.answer = 'silent'
        const sessionId = await callFails(30)
        expect(hub.asked.length).toBeGreaterThan(1)
        expect(started).toEqual([])
        expect(sessionClaim(sessionId)).toBeNull()
    })
})

describe('the end of a video call', () => {
    async function meetingEnds(personId: string | null): Promise<void> {
        const session = await createSession(id, 'Weekly')
        const meetingId = `meeting-${session.id}`
        await insertMeeting({ id: meetingId, agentId: id, sessionId: session.id, provider: 'meet', title: 'Weekly', url: 'https://meet.google.com/abc-defg-hij', state: 'joining', transcriptPath: null, startedAt: new Date().toISOString(), joinAt: null, intro: null, personId })
        await wakeOnEnd(id, meetingId, { start, pollMs: 1 })
    }

    it('wakes the coworker with what the person who sent it may do now', async () => {
        hub.answer = { computer: true, run: now }
        await meetingEnds('member-b')
        expect(started).toEqual([expect.objectContaining({ source: 'meeting', ...now })])
    })

    it('wakes nobody once that person has no access', async () => {
        await meetingEnds('member-b')
        expect(started).toEqual([])
    })

    it('still wakes a coworker no one sent there', async () => {
        await meetingEnds(null)
        expect(started).toEqual([expect.objectContaining({ source: 'meeting' })])
        expect(hub.asked).toEqual([])
    })
})

describe('what a run tells the hub about its person', () => {
    async function headersOf(trigger: RunTrigger): Promise<Record<string, string>> {
        turns.callers.length = 0
        const session = await createSession(id, 'the work')
        await (await runAgent(await getAgent(id), session.id, 'Carry on.', undefined, undefined, undefined, trigger)).settled
        return hubCallerHeaders(turns.callers[0]!)
    }

    it.each<RunTrigger>([
        { source: 'call_end', coworker: 'callee', callSessionId: 'c1', failed: true, ...now },
        { source: 'job', computer: 'studio-pc', jobId: 'job-1', ...now },
        { source: 'meeting', meetingId: 'meeting-1', reason: 'end', ...now },
        { source: 'chat', ...now },
    ])('names them once it has no token of theirs ($source)', async trigger => {
        expect(await headersOf(trigger)).toEqual({ 'x-rerun-agent': id, [RUN_PERSON_HEADER]: 'member-b' })
    })

    it('hands back their token while it has one, and names nobody for a routine', async () => {
        expect(await headersOf(chat)).toEqual({ 'x-rerun-agent': id, [FOREMAN_HUB_TOKEN_HEADER]: 'signed-for-b' })
        expect(await headersOf({ source: 'schedule', slug: 'weekly', name: 'Weekly' })).toEqual({ 'x-rerun-agent': id })
    })
})
