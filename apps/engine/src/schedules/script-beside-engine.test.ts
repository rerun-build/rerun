import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'
import type { ScriptLaunch, ScriptUnit } from '../runtime/resources/script-units.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-script-beside-'))
process.env.RERUN_API_KEY = ''

const systemd = vi.hoisted(() => ({
    available: true,
    refuses: null as string | null,
    units: new Map<string, ScriptUnit>(),
    launches: [] as ScriptLaunch[],
    stopped: [] as string[],
    cleared: [] as string[],
    waiting: new Map<string, (unit: ScriptUnit | null) => void>(),
    end(runId: string, unit: Partial<ScriptUnit> | null) {
        const ended = unit && { alive: false, timedOut: false, killed: false, status: 0, ...unit }
        if (ended) systemd.units.set(runId, ended)
        else systemd.units.delete(runId)
        systemd.waiting.get(runId)?.(ended)
        systemd.waiting.delete(runId)
    },
}))

vi.mock('../runtime/resources/script-units.js', () => ({
    scriptUnitsAvailable: () => systemd.available,
    launchScriptUnit: async (launch: ScriptLaunch) => {
        if (systemd.refuses) throw new Error(systemd.refuses)
        systemd.launches.push(launch)
        systemd.units.set(launch.runId, { alive: true, timedOut: false, killed: false, status: 0 })
    },
    scriptUnits: async () => new Map(systemd.units),
    scriptUnitEnd: (runId: string) => new Promise(done => (systemd.units.get(runId)?.alive ? systemd.waiting.set(runId, done) : done(systemd.units.get(runId) ?? null))),
    scriptUnitOutput: async () => 'last line\n',
    stopScriptUnit: async (runId: string) => {
        systemd.stopped.push(runId)
        systemd.end(runId, { status: 143 })
    },
    clearScriptUnit: async (runId: string) => {
        systemd.cleared.push(runId)
        systemd.units.delete(runId)
    },
}))

const notified = vi.hoisted(() => [] as Array<Record<string, unknown>>)
vi.mock('../runtime/notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../runtime/notify.js')>()),
    sendNotification: async (payload: Record<string, unknown>) => {
        notified.push(payload)
        return { delivered: true }
    },
}))

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { insertAgentIndex } = await import('../db/repos/agents.js')
const { getRun, startScriptRun } = await import('../db/repos/runs.js')
const { reconcileInterruptedRuns } = await import('../runtime/reconcile.js')
const { abortRun, activeRunCount, routineClaim } = await import('../runtime/run-control.js')
const { fireSchedule } = await import('../runtime/scheduler.js')
const { readSchedule, writeSchedule } = await import('./loader.js')
const { resumeScriptUnits, stopLeftoversOf } = await import('./script-run.js')

const id = 'nightshift'
const scriptWith = (timeoutSec: number) => ({ runsOn: null, folder: 'shared/', timeoutSec, notify: 'failures' as const })
const routine = (name: string, timeoutSec: number) => writeSchedule(id, { name, body: 'python3 bot.py', cron: '*/5 * * * *', kind: 'script', script: scriptWith(timeoutSec) })
const outcomes = () => notified.filter(payload => payload.event === 'agent.schedule.completed')
const statusOf = async (runId: string) => (await getRun(id, runId))?.status

beforeAll(async () => {
    await migrate()
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'nightshift' }))
    await insertAgentIndex(id, 'nightshift')
})

beforeEach(async () => {
    for (const runId of [...systemd.waiting.keys()]) await abortRun(runId)
    systemd.available = true
    systemd.refuses = null
    systemd.units.clear()
    systemd.launches.length = 0
    systemd.stopped.length = 0
    systemd.cleared.length = 0
    notified.length = 0
})

describe('a script beside the engine', () => {
    it('holds no update back, and keeps how it ended', async () => {
        const { runId } = await fireSchedule(id, await routine('Sync', 300))
        await vi.waitFor(() => expect(systemd.launches).toEqual([expect.objectContaining({ runId, command: 'python3 bot.py', timeoutSec: 300 })]))
        await vi.waitFor(() => expect(activeRunCount()).toBe(0))
        expect(routineClaim(id, 'sync')?.runId).toBe(runId)

        systemd.end(runId, { status: 2 })
        await vi.waitFor(async () => expect(await getRun(id, runId)).toMatchObject({ status: 'error', exitCode: 2, scriptOutput: 'last line\n', error: 'exit code 2: last line' }))
        expect(systemd.cleared).toEqual([runId])
        await vi.waitFor(() => expect(routineClaim(id, 'sync')).toBeNull())
    })

    it.each([
        ['at its limit', { timedOut: true, killed: true, status: 15 }, { status: 'error', exitCode: 124, error: 'Stopped after 1 h: last line' }],
        ['killed', { killed: true, status: 9 }, { status: 'error', exitCode: 137 }],
        ['gone without a trace', null, { status: 'error', exitCode: null }],
    ] as const)('says how it ended: %s', async (_, end, row) => {
        const { runId } = await fireSchedule(id, await routine('Ending', 3600))
        await vi.waitFor(() => expect(systemd.waiting.has(runId)).toBe(true))
        systemd.end(runId, end)
        await vi.waitFor(async () => expect(await getRun(id, runId)).toMatchObject(row))
    })

    it('stops with a cancel, told as no failure', async () => {
        const { runId } = await fireSchedule(id, await routine('Cancelled', 300))
        await vi.waitFor(() => expect(systemd.waiting.has(runId)).toBe(true))
        await abortRun(runId)
        expect(systemd.stopped).toEqual([runId])
        expect(await getRun(id, runId)).toMatchObject({ status: 'cancelled', error: null })
    })

    it('runs inside the engine when systemd refuses it', async () => {
        systemd.refuses = 'Access denied'
        const short = await writeSchedule(id, { name: 'Short', body: 'echo inside', cron: '0 * * * *', kind: 'script', script: scriptWith(60) })
        const { runId } = await fireSchedule(id, short)
        await vi.waitFor(async () => expect(await getRun(id, runId)).toMatchObject({ status: 'done', scriptOutput: 'inside\n' }))
    })
})

// A restart of the engine: the rows and the units stay, what the process held in memory is gone.
describe('after a restart of the engine', () => {
    const running = async (name: string, timeoutSec: number, unit: ScriptUnit | null) => {
        const schedule = await routine(name, timeoutSec)
        const run = await startScriptRun(id, schedule.slug)
        if (unit) systemd.units.set(run.id, unit)
        return { slug: schedule.slug, runId: run.id }
    }
    const alive = { alive: true, timedOut: false, killed: false, status: 0 }

    it('follows again a script that kept running, and says nothing of it', async () => {
        const { slug, runId } = await running('Kept', 3600, alive)
        await reconcileInterruptedRuns()
        await resumeScriptUnits()
        expect(await statusOf(runId)).toBe('running')
        expect(outcomes()).toEqual([])
        expect(activeRunCount()).toBe(0)
        expect((await fireSchedule(id, await readSchedule(id, slug))).runId).toBe(runId)
        expect(systemd.launches).toEqual([])

        systemd.end(runId, { status: 0 })
        await vi.waitFor(async () => expect(await getRun(id, runId)).toMatchObject({ status: 'done', exitCode: 0, scriptOutput: 'last line\n' }))
    })

    it('settles one that ended while the engine was away', async () => {
        const { runId } = await running('Ended', 3600, { alive: false, timedOut: false, killed: false, status: 5 })
        await reconcileInterruptedRuns()
        await resumeScriptUnits()
        await vi.waitFor(async () => expect(await getRun(id, runId)).toMatchObject({ status: 'error', exitCode: 5 }))
    })

    it('fails a script the reboot cut', async () => {
        const { runId } = await running('Cut', 3600, null)
        await reconcileInterruptedRuns()
        await resumeScriptUnits()
        expect(await statusOf(runId)).toBe('error')
        expect(systemd.launches).toEqual([])
    })

    it('stops a script no run follows any more', async () => {
        systemd.units.set('orphan', alive)
        await resumeScriptUnits()
        await vi.waitFor(() => expect(systemd.cleared).toEqual(['orphan']))
        expect(systemd.stopped).toEqual(['orphan'])
    })
})

describe('what a script left running in the background', () => {
    const leftBy = async (name: string) => {
        const { runId } = await fireSchedule(id, await routine(name, 300))
        await vi.waitFor(() => expect(systemd.waiting.has(runId)).toBe(true))
        systemd.end(runId, { status: 0 })
        await vi.waitFor(async () => expect(await statusOf(runId)).toBe('done'))
        systemd.units.set(runId, { alive: false, timedOut: false, killed: false, status: 0 })
        return runId
    }

    it('goes with its coworker, and leaves the units of the others', async () => {
        const left = [await leftBy('One'), await leftBy('Two')]
        systemd.units.set('of-someone-else', { alive: true, timedOut: false, killed: false, status: 0 })
        await stopLeftoversOf(id)
        expect(systemd.stopped).toEqual(left)
    })
})
