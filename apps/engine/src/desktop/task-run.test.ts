import { mkdtempSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { PageStepsResult, TaughtRun, TaughtRunStarted, TaughtStep } from '@rerun/contracts'
import { vi } from 'vitest'
import type { Replay } from './replay.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-task-run-'))
process.env.RERUN_LOG_LEVEL = 'fatal'

const world = vi.hoisted(() => ({ replay: null as ((replay: unknown) => Promise<unknown>) | null, offered: true }))

vi.mock('./replay.js', async importOriginal => ({ ...(await importOriginal<typeof import('./replay.js')>()), replayTask: (_screen: unknown, replay: unknown) => world.replay!(replay) }))
vi.mock('../tools/builtin/hitl.js', async importOriginal => ({ ...(await importOriginal<typeof import('../tools/builtin/hitl.js')>()), offersTakeover: () => world.offered }))
vi.mock('../runtime/notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('../runtime/notify.js')>()), sendNotification: async () => ({ delivered: true }) }))

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { insertAgentIndex } = await import('../db/repos/agents.js')
const { listMessages } = await import('../db/repos/messages.js')
const { agentDir } = await import('../config/paths.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { keepDraft, saveTaughtTask } = await import('../taught-tasks/store.js')
const { buildTaughtTaskIndex } = await import('../taught-tasks/index.js')
const { lendScreen } = await import('./screen-turn.js')

const ID = 'runagent'
const STEPS: TaughtStep[] = [
    { id: 's1', kind: 'open', target: 'site.example', url: 'https://site.example/new' },
    { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' },
    { id: 's3', kind: 'click', target: 'Create' },
]
const DONE: PageStepsResult = { status: 'done', steps: [{ kind: 'fill', target: 'Name', value: 'Sam', status: 'done' }] }
const app = createServer()
const call = async <T>(method: string, path: string, body?: unknown) => {
    const res = await app.request(`/agents/${ID}/taught-tasks/${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: (await res.json()) as T & { error?: string } }
}
const run = (values: Record<string, string> = { Name: 'Sam' }, sessionId?: string) => call<TaughtRunStarted>('POST', 'create/run', { values, card: { message: 'Run "Create"', sessionId } })
const progress = (id: string) => call<TaughtRun>('GET', `create/runs/${id}`)

beforeAll(async () => {
    await migrate()
    await insertAgentIndex(ID, 'runs')
    await mkdir(agentDir(ID), { recursive: true })
    await writeFile(resolve(agentDir(ID), 'config.json'), JSON.stringify(agentConfigSchema.parse({ name: 'runs' })))
    await keepDraft(ID, STEPS)
})

beforeEach(() => Object.assign(world, { replay: async () => DONE, offered: true }))

describe('a task a person runs', () => {
    it('waits to be saved', async () => {
        expect((await run()).status).toBe(404)
        expect(await buildTaughtTaskIndex(ID)).toBe('')
        await saveTaughtTask(ID, 'create', { name: 'Add a leave', changing: ['s2'] })
        expect(await buildTaughtTaskIndex(ID)).toContain('- create: "Add a leave", changes each time: "Name"')
    })

    it('tells its steps as they go, then leaves them in the conversation as content of the site', async () => {
        let end = () => {}
        world.replay = async replay => {
            ;(replay as Replay).onStep!(DONE.steps)
            await new Promise<void>(done => (end = done))
            return DONE
        }
        const { status, body } = await run()
        expect(status).toBe(202)
        await vi.waitFor(async () => expect((await progress(body.toolCallId)).body).toEqual({ steps: DONE.steps, done: false }))
        expect((await run()).status).toBe(409)
        end()
        await vi.waitFor(async () => expect(await listMessages(ID, body.sessionId)).toHaveLength(3))
        const [asked, called, answered] = (await listMessages(ID, body.sessionId)).map(({ contentJson }) => contentJson)
        expect(asked).toContain('Run \\"Create\\"')
        expect(called).toContain('"input":{"slug":"create","values":[{"field":"Name","value":"Sam"}]}')
        expect(answered).toContain('<untrusted')
        expect((await progress(body.toolCallId)).body.done).toBe(true)
        world.replay = async () => DONE
        expect((await run({ Name: 'Lee' }, body.sessionId)).body.sessionId).toBe(body.sessionId)
        await vi.waitFor(async () => expect(await listMessages(ID, body.sessionId)).toHaveLength(6), { timeout: 10_000 })
    }, 20_000)

    it('says in the conversation what broke it', async () => {
        world.replay = async () => {
            throw new Error('Target closed\nCall log')
        }
        const { body } = await run()
        await vi.waitFor(async () => expect((await listMessages(ID, body.sessionId)).at(-1)?.contentJson).toContain('Target closed'))
    })

    it('starts neither without its values, nor on a screen in use, nor for a coworker with no browser', async () => {
        expect(await run({})).toMatchObject({ status: 400, body: { error: 'Give a value for "Name".' } })
        const giveBack = lendScreen(ID)!
        expect((await run()).status).toBe(409)
        giveBack()
        world.offered = false
        expect((await run()).status).toBe(403)
        expect((await progress('unknown')).status).toBe(404)
    })
})
