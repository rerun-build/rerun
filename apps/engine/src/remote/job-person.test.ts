import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { RemoteJob } from '@rerun/contracts'
import type { RunTrigger } from '../runtime/context.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-job-person-'))
process.env.RERUN_API_KEY = 'box-key'

type Listener = (computerId: string, event: unknown, connection: unknown) => void
const remote = vi.hoisted(() => ({ tell: (() => {}) as Listener }))
vi.mock('./registry.js', () => ({
    liveConnection: () => null,
    onRemoteEvent: (listener: Listener) => {
        remote.tell = listener
        return () => {}
    },
}))
vi.mock('./store.js', async importOriginal => ({ ...(await importOriginal<typeof import('./store.js')>()), getComputer: async () => ({ id: 'c1', handle: 'studio-pc' }) }))
vi.mock('../agents/loader.js', async importOriginal => ({ ...(await importOriginal<typeof import('../agents/loader.js')>()), agentExists: (id: string) => id === 'editor' }))
vi.mock('../agents/registry.js', () => ({ getAgent: async (id: string) => ({ id, config: { name: 'Editor', enabled: true } }) }))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { migrate } = await import('../db/migrate.js')
const { createSession } = await import('../db/repos/sessions.js')
const { jobContext, readJobContext, startJobWakes } = await import('./job-wake.js')
const { NO_ACCESS, personHub } = await import('../runtime/__fixtures__/person-hub.js')

const now = { callableAgentIds: ['editor'], permissions: ['coworkers.use'], brainReader: { id: 'member-b', all: false, boxes: ['box-1'] } }
const heard: string[] = []
const connection = { acknowledgeJob: (id: string) => heard.push(id), call: async () => ({ output: 'done' }) }
let hub: ReturnType<typeof personHub>
let started: RunTrigger[]

beforeAll(async () => {
    await migrate()
    startJobWakes({
        pollMs: 1,
        start: (async (_agent: unknown, _session: string, _message: string, _override: unknown, trigger: RunTrigger) => {
            started.push(trigger)
            return {}
        }) as never,
    })
})
beforeEach(() => {
    hub = personHub()
    started = []
    heard.length = 0
})
afterEach(() => hub.off())

async function finishedJob(id: string, personId?: string): Promise<RemoteJob> {
    const session = await createSession('editor', 'Render')
    const at = new Date().toISOString()
    return { id, command: 'make', cwd: '/', state: 'succeeded', exitCode: 0, startedAt: at, endedAt: at, context: jobContext({ agentId: 'editor', sessionId: session.id, ...(personId ? { personId } : {}) }, 'c1') } as RemoteJob
}
const tell = (job: RemoteJob) => remote.tell('c1', { event: 'job.finished', job }, connection)

describe('the end of a job someone had started', () => {
    it('wakes the coworker with what that person may do now', async () => {
        hub.answer = { computer: true, run: now }
        tell(await finishedJob('job-1', 'member-b'))
        await vi.waitFor(() => expect(heard).toEqual(['job-1']))
        expect(started).toEqual([expect.objectContaining({ source: 'job', jobId: 'job-1', ...now })])
    })

    it('is heard and wakes nobody once that person has no access', async () => {
        hub.answer = NO_ACCESS
        tell(await finishedJob('job-2', 'member-b'))
        await vi.waitFor(() => expect(heard).toEqual(['job-2']))
        expect(started).toEqual([])
    })

    it('is told again while the hub does not answer, then wakes once', async () => {
        hub.answer = 'silent'
        const job = await finishedJob('job-3', 'member-b')
        tell(job)
        await vi.waitFor(() => expect(hub.asked).toHaveLength(1))
        await new Promise(done => setTimeout(done, 50))
        expect(started).toEqual([])
        expect(heard).toEqual([])
        hub.answer = { computer: true, run: now }
        tell(job)
        await vi.waitFor(() => expect(heard).toEqual(['job-3']))
        expect(started).toHaveLength(1)
    })

    it('wakes as before for a job no one was behind', async () => {
        tell(await finishedJob('job-4'))
        await vi.waitFor(() => expect(heard).toEqual(['job-4']))
        expect(started).toEqual([{ source: 'job', computer: 'studio-pc', jobId: 'job-4' }])
        expect(hub.asked).toEqual([])
    })
})

describe('the person a job carries', () => {
    const context = { agentId: 'editor', sessionId: 's1' }

    it('is signed with the rest: neither changed nor taken out on the computer', () => {
        const signed = jobContext({ ...context, personId: 'member-b' }, 'c1', 'box-key')
        expect(readJobContext(signed, 'c1', 'box-key')).toEqual({ ...context, personId: 'member-b' })
        const without = { ...JSON.parse(signed), p: undefined }
        expect(readJobContext(JSON.stringify(without), 'c1', 'box-key')).toBeNull()
        expect(readJobContext(JSON.stringify({ ...without, p: 'member-a' }), 'c1', 'box-key')).toBeNull()
        expect(readJobContext(JSON.stringify({ ...without, r: 'member-b' }), 'c1', 'box-key')).toBeNull()
    })

    it('leaves a job started before it readable', () => {
        const before = jobContext(context, 'c1', 'box-key')
        expect(JSON.parse(before)).not.toHaveProperty('p')
        expect(readJobContext(before, 'c1', 'box-key')).toEqual(context)
    })
})
