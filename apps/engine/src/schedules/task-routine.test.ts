import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { TASK_ROUTINE_COMMAND, type PageStepsResult, type RoutineTask, type TaughtStep } from '@rerun/contracts'
import { vi } from 'vitest'
import type { LoadedAgent } from '../agents/types.js'
import type { Replay } from '../desktop/replay.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-task-routine-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const world = vi.hoisted(() => ({ replay: null as ((replay: unknown) => Promise<unknown>) | null, offered: true, released: 0, told: [] as Array<Record<string, unknown>> }))

vi.mock('../desktop/replay.js', async importOriginal => ({ ...(await importOriginal<typeof import('../desktop/replay.js')>()), mayReplay: () => world.offered, replayTask: (_screen: unknown, replay: unknown) => world.replay!(replay) }))
vi.mock('../desktop/page-screen.js', async importOriginal => ({ ...(await importOriginal<typeof import('../desktop/page-screen.js')>()), pageScreen: () => ({ release: () => void world.released++ }) }))
vi.mock('../runtime/notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/notify.js')>()),
    sendNotification: async (payload: Record<string, unknown>) => {
        world.told.push(payload)
        return { delivered: true }
    },
}))

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { scheduleFile } = await import('../config/paths.js')
const { getRun } = await import('../db/repos/runs.js')
const { abortRun } = await import('../runtime/run-control.js')
const { keepDraft, saveTaughtTask } = await import('../taught-tasks/store.js')
const { deleteFiredOneOff, markFired, readSchedule, updateScheduleAt, writeSchedule } = await import('./loader.js')
const { fireScript } = await import('./script-run.js')
const { routineTaskRefusal, runTaskRoutine } = await import('./task-routine.js')

const ID = 'shown'
const agent = { id: ID, env: {}, config: { name: 'shown', browserAllowedSites: [], tools: {} } } as unknown as LoadedAgent
const STEPS: TaughtStep[] = [
    { id: 's1', kind: 'open', target: 'site.example', url: 'https://site.example/new' },
    { id: 's2', kind: 'fill', target: 'Name', value: 'Alex' },
    { id: 's3', kind: 'click', target: 'Create' },
]
const TASK: RoutineTask = { slug: 'create', values: { Name: 'Sam' } }
const DONE: PageStepsResult = {
    status: 'done',
    steps: [
        { kind: 'fill', target: 'Name', value: 'Sam', status: 'done' },
        { kind: 'click', target: 'Create', status: 'done' },
    ],
}
const STOPPED: PageStepsResult = { status: 'stopped', steps: [{ kind: 'fill', target: 'Name', status: 'failed', problem: 'missing' }], reason: 'Nothing on this page is called "Name".' }
const script = (task: RoutineTask = TASK) => ({ runsOn: null, folder: 'shared/', timeoutSec: 300 as const, notify: 'failures' as const, task })
const routine = (name: string, timing: { cron: string } | { runAt: string } = { cron: '0 9 * * 1' }) => writeSchedule(ID, { name, body: '', ...timing, kind: 'script', script: script() })

beforeAll(async () => {
    const { task } = await keepDraft(ID, STEPS)
    await saveTaughtTask(ID, task.slug, { name: 'Create', changing: ['s2'] })
})

beforeEach(() => {
    Object.assign(world, { replay: async () => DONE, offered: true, released: 0 })
    world.told.length = 0
})

describe('a routine that runs a shown task', () => {
    it('keeps the task and its values in its file, next to a command that only fails', async () => {
        const schedule = await routine('Weekly entry')
        expect(await readSchedule(ID, schedule.slug)).toMatchObject({ kind: 'script', script: { task: TASK }, body: TASK_ROUTINE_COMMAND })
        const file = await readFile(scheduleFile(ID, schedule.slug), 'utf8')
        expect(file).toContain('slug: create')
        const renamed = await updateScheduleAt(ID, schedule.slug, { name: 'Weekly entries', body: 'rm -rf /' })
        expect(renamed).toMatchObject({ script: { task: TASK }, body: TASK_ROUTINE_COMMAND })
    })

    it('leaves the file of a routine that runs a command as it was', async () => {
        const schedule = await writeSchedule(ID, { name: 'Plain', body: 'echo hi', cron: '0 9 * * 1', kind: 'script', script: { runsOn: null, folder: 'shared/', timeoutSec: 60, notify: 'failures' } })
        expect(await readFile(scheduleFile(ID, schedule.slug), 'utf8')).not.toContain('task')
        expect(schedule.body).toBe('echo hi')
    })

    it('does the task again with its values, and keeps what became of each step', async () => {
        let given: Replay | null = null
        world.replay = async replay => {
            given = replay as Replay
            return DONE
        }
        const { runId, settled } = await fireScript(agent, await routine('Weekly entry'))
        await settled
        expect(given).toMatchObject({ values: { Name: 'Sam' }, version: { changing: ['s2'] } })
        expect(await getRun(ID, runId)).toMatchObject({ status: 'done', exitCode: 0, scriptOutput: '✓ fill Name: Sam\n✓ click Create', error: null })
        expect(world.released).toBe(1)
    })

    it('fails where the site stopped it, and says so to the team', async () => {
        world.replay = async () => STOPPED
        const { runId, settled } = await fireScript(agent, await routine('Weekly entry'))
        await settled
        expect(await getRun(ID, runId)).toMatchObject({ status: 'error', exitCode: 1, error: 'exit code 1: Nothing on this page is called "Name".' })
        expect(world.told).toContainEqual(expect.objectContaining({ event: 'agent.schedule.completed', kind: 'error' }))
    })

    it('is stopped by a cancel, and gives the screen back', async () => {
        let begin = () => {}
        const started = new Promise<void>(done => (begin = done))
        world.replay = replay => {
            begin()
            return new Promise((_, fail) => (replay as Replay).signal!.addEventListener('abort', () => fail(new Error('aborted'))))
        }
        const { runId, settled } = await fireScript(agent, await routine('Weekly entry'))
        await started
        abortRun(runId)
        await settled
        expect(await getRun(ID, runId)).toMatchObject({ status: 'cancelled' })
        expect(world.released).toBe(1)
    })

    it('stops at its limit with the steps already done', async () => {
        world.replay = replay => {
            ;(replay as Replay).onStep!([DONE.steps[0]!])
            return new Promise((_, fail) => (replay as Replay).signal!.addEventListener('abort', () => fail(new Error('aborted'))))
        }
        expect(await runTaskRoutine(agent, TASK, 0.05, new AbortController().signal)).toMatchObject({ exitCode: 124, timedOut: true, output: expect.stringMatching(/^✓ fill Name: Sam\nStopped after/) })
    })

    it('fails without touching the screen when the browser is off or the task is gone', async () => {
        world.replay = async () => expect.unreachable()
        expect(await runTaskRoutine(agent, { slug: 'other', values: {} }, 60, new AbortController().signal)).toMatchObject({ exitCode: null, error: 'No task is saved as "other".' })
        world.offered = false
        expect(await runTaskRoutine(agent, TASK, 60, new AbortController().signal)).toMatchObject({ exitCode: null, error: expect.stringContaining('may not act in its browser') })
    })

    it('is refused when its values are not those the task takes', async () => {
        expect(await routineTaskRefusal(ID, TASK)).toBeNull()
        expect(await routineTaskRefusal(ID, { slug: 'create', values: {} })).toBe('Give a value for "Name".')
        expect(await routineTaskRefusal(ID, { slug: 'create', values: { Nom: 'Sam' } })).toContain('no value named "Nom"')
        expect(await routineTaskRefusal(ID, { slug: 'other', values: {} })).toBe('No task is saved as "other".')
    })

    it('keeps a one-off whose values changed while it ran', async () => {
        const firedAt = '2026-12-31T10:00:00.000Z'
        const fired = await routine('Once', { runAt: '2026-12-31T09:59:00.000Z' })
        await markFired(ID, fired.slug, firedAt)
        await updateScheduleAt(ID, fired.slug, { script: script({ slug: 'create', values: { Name: 'Kim' } }) })
        expect(await deleteFiredOneOff(ID, fired, firedAt)).toBe(false)
        await updateScheduleAt(ID, fired.slug, { script: script() })
        expect(await deleteFiredOneOff(ID, fired, firedAt)).toBe(true)
    })
})
