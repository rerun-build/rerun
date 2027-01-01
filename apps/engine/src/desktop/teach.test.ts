import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { TaughtStep, TaughtTask } from '@rerun/contracts'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-teach-'))
process.env.RERUN_LOG_LEVEL = 'fatal'

const world = vi.hoisted(() => ({ context: null as EventEmitter | null, steps: [] as unknown[], onStep: () => {}, stopped: 0, handedBack: 0, keptOpen: 0, viewers: 1, notifications: [] as Array<Record<string, unknown>>, opening: null as Promise<void> | null }))

vi.mock('./takeover.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./takeover.js')>()),
    startTakeover: async () => {
        await world.opening
    },
    joinableBrowser: () => Promise.resolve(world.context),
    handBackTakeover: async () => {
        world.handedBack++
        return { url: null }
    },
    keepTakeoverOpen: () => void world.keptOpen++,
}))
vi.mock('./session.js', async importOriginal => ({ ...(await importOriginal<typeof import('./session.js')>()), viewersOf: () => world.viewers }))
vi.mock('./recorder.js', () => ({
    recordGestures: (_context: unknown, onStep: () => void) => {
        world.onStep = onStep
        return { steps: () => world.steps, stop: async () => void world.stopped++ }
    },
}))
vi.mock('../runtime/notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/notify.js')>()),
    sendNotification: async (input: Record<string, unknown>) => {
        world.notifications.push(input)
        return { delivered: true }
    },
}))

const { afterEach, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { createServer } = await import('../http/server.js')
const { migrate } = await import('../db/migrate.js')
const { insertAgentIndex } = await import('../db/repos/agents.js')
const { createSession, listSessions } = await import('../db/repos/sessions.js')
const { listMessages } = await import('../db/repos/messages.js')
const { claimSession, releaseSession } = await import('../runtime/run-control.js')
const { agentsOnScreen, handsFree, lendScreen, screenIsLent, takeScreen } = await import('./screen-turn.js')
const { agentDir } = await import('../config/paths.js')
const { mkdir, writeFile } = await import('node:fs/promises')
const { agentConfigSchema } = await import('../agents/types.js')

const ID = 'shownagent'
const CARD = { message: 'Show a task' }
const STEPS: TaughtStep[] = [
    { id: 's1', kind: 'open', target: 'site.example', url: 'https://site.example/new' },
    { id: 's2', kind: 'fill', target: 'Name', value: 'Alex, leave' },
    { id: 's3', kind: 'choose', target: 'Calendar', value: 'Team' },
    { id: 's4', kind: 'click', target: 'Create' },
]
const app = createServer()
const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(`/agents/${ID}${path}`, { method, headers: { 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    return { status: res.status, body: (await res.json()) as Record<string, never> & { task: TaughtTask | null; tasks: TaughtTask[]; teaching: { steps: unknown[] } | null; error?: string } }
}
const show = async (card: object = CARD, again?: string) => {
    await call('POST', '/teach', { card, ...(again ? { again } : {}) })
    return (await call('POST', '/teach/stop')).body.task
}

beforeAll(async () => {
    await migrate()
    await insertAgentIndex(ID, 'shown')
    await mkdir(agentDir(ID), { recursive: true })
    await writeFile(resolve(agentDir(ID), 'config.json'), JSON.stringify(agentConfigSchema.parse({ name: 'shown' })))
})

beforeEach(() => {
    Object.assign(world, { context: new EventEmitter(), steps: STEPS, stopped: 0, handedBack: 0, keptOpen: 0, viewers: 1, notifications: [], opening: null })
})

afterEach(async () => {
    vi.useRealTimers()
    await call('DELETE', '/teach')
    for (const task of (await call('GET', '/taught-tasks')).body.tasks) await call('DELETE', `/taught-tasks/${task.slug}`)
})

describe('showing a coworker a task', () => {
    it('keeps the screen for the person and tells the steps as they come', async () => {
        world.steps = []
        expect((await call('POST', '/teach', { card: CARD })).status).toBe(201)
        expect(screenIsLent(ID)).toBe(true)
        expect(agentsOnScreen()).not.toContain(ID)
        expect(await handsFree(ID, undefined)).toBe(false)
        world.steps = STEPS.slice(0, 2)
        world.onStep()
        expect(world.keptOpen).toBe(1)
        expect((await call('GET', '/teach')).body.teaching?.steps).toHaveLength(2)
        await call('DELETE', '/teach')
        expect(screenIsLent(ID)).toBe(false)
        expect((await call('GET', '/teach')).body.teaching).toBeNull()
        expect((await call('GET', '/taught-tasks')).body.tasks).toEqual([])
        expect(world.handedBack).toBe(1)
    })

    it('waits for a run that has its hands on the screen', async () => {
        let free = () => {}
        await takeScreen(ID, {}, { onTaken: release => (free = release) })
        const refused = await call('POST', '/teach', { card: CARD })
        expect(refused.status).toBe(409)
        expect(refused.body.error).toContain('using its screen')
        free()
        const giveBack = lendScreen(ID)
        expect(lendScreen(ID)).toBeNull()
        giveBack?.()
        expect(screenIsLent(ID)).toBe(false)
    })

    it('leaves a draft named after the last button, which runs once it is saved', async () => {
        const task = await show()
        expect(task).toMatchObject({ slug: 'create', name: 'Create', saved: null, draft: { steps: STEPS, changing: [] } })
        const saved = await call('PUT', '/taught-tasks/create', { name: 'Add a leave', changing: ['s2'] })
        expect(saved.body).toMatchObject({ slug: 'create', name: 'Add a leave', draft: null, saved: { steps: STEPS, changing: ['s2'] } })
        expect((await call('PUT', '/taught-tasks/create', { name: 'Add a leave', changing: ['s4'] })).status).toBe(400)
        expect((await call('PUT', '/taught-tasks/unknown', { name: 'x', changing: [] })).status).toBe(404)
    })

    it('shown again, keeps its name and what runs until the new take is saved', async () => {
        await show()
        await call('PUT', '/taught-tasks/create', { name: 'Add a leave', changing: ['s2'] })
        world.steps = [STEPS[0], { ...STEPS[1], id: 'n2', value: 'Maria, leave' }, STEPS[3]]
        const again = await show(CARD, 'create')
        expect(again).toMatchObject({ slug: 'create', name: 'Add a leave', saved: { steps: STEPS, changing: ['s2'] }, draft: { changing: ['n2'] } })
        expect((await call('GET', '/taught-tasks')).body.tasks).toHaveLength(1)
    })

    it('leaves its card in the conversation it was asked from, once that one is free', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
        const session = await createSession(ID, 'Leaves')
        claimSession(session.id, 'a-run')
        await show({ ...CARD, sessionId: session.id })
        await vi.advanceTimersByTimeAsync(3_000)
        expect(await listMessages(ID, session.id)).toEqual([])
        releaseSession('a-run')
        await vi.advanceTimersByTimeAsync(3_000)
        await vi.waitFor(async () => expect(await listMessages(ID, session.id)).toHaveLength(3))
        const [asked, shown] = (await listMessages(ID, session.id)).map(row => JSON.parse(row.contentJson)[0])
        expect(asked).toEqual({ type: 'text', text: 'Show a task' })
        expect(shown).toMatchObject({ type: 'tool-call', toolName: 'task_shown', input: { slug: 'create' } })
        await vi.waitFor(() => expect(world.notifications).toMatchObject([{ event: 'agent.session.written', sessionId: session.id }]))
    })

    it('opens a conversation for its card when it was asked from none', async () => {
        const before = (await listSessions(ID)).length
        await show()
        await vi.waitFor(async () => expect(await listSessions(ID)).toHaveLength(before + 1))
        await vi.waitFor(() => expect(world.notifications.map(({ event }) => event)).toEqual(['agent.session.created', 'agent.session.written']))
    })

    it('keeps what was done when the person leaves the screen or the browser closes', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
        await call('POST', '/teach', { card: CARD })
        world.viewers = 0
        await vi.advanceTimersByTimeAsync(60_000)
        await vi.waitFor(async () => expect((await call('GET', '/taught-tasks')).body.tasks).toHaveLength(1))
        await call('POST', '/teach', { card: CARD })
        world.context?.emit('close')
        await vi.waitFor(async () => expect((await call('GET', '/taught-tasks')).body.tasks.map(task => task.slug)).toEqual(['create', 'create-2']))
    })

    it('keeps nothing when nothing was done, nor when it is dropped while the browser opens', async () => {
        world.steps = []
        expect(await show()).toBeNull()
        world.steps = STEPS.slice(0, 1)
        expect(await show()).toBeNull()
        let open = () => {}
        world.opening = new Promise(done => (open = done))
        const starting = call('POST', '/teach', { card: CARD })
        await vi.waitFor(() => expect(screenIsLent(ID)).toBe(true))
        await call('DELETE', '/teach')
        open()
        await starting
        expect(screenIsLent(ID)).toBe(false)
        expect((await call('GET', '/teach')).body.teaching).toBeNull()
    })

    it('gives the screen back when the browser does not open', async () => {
        world.context = null
        expect((await call('POST', '/teach', { card: CARD })).status).toBe(502)
        expect(screenIsLent(ID)).toBe(false)
    })
})
