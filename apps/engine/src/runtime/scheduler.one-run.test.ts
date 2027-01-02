import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-scheduler-one-run-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const state = vi.hoisted(() => ({
    agents: {} as Record<string, { id: string; config: { enabled: boolean; kind?: string } }>,
    agentIds: [] as string[],
    schedules: {} as Record<string, Array<{ slug: string }>>,
    due: new Set<string>(),
    computer: true,
    launchError: null as Error | null,
    sessions: 0,
    runs: [] as Array<{ sessionId: string; trigger: unknown; runId: string; finish: (o: { kind: 'done' }) => void }>,
    scriptRuns: [] as Array<{ slug: string; finish: () => void }>,
    pausedRuns: [] as Array<{ sessionId: string; slug: string }>,
    liftHeld: Promise.resolve(),
    checkins: [] as Array<{ reason: string; slug?: string }>,
    markFired: vi.fn<(agentId: string, slug: string, at: string) => Promise<void>>(async () => {}),
}))

vi.mock('../checkins/pulse.js', () => ({ runPulseIfDue: async () => {} }))
vi.mock('../checkins/settle.js', () => ({ announcePendingCheckins: async () => {} }))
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
vi.mock('../memory/maintenance.js', () => ({ sweepMemoriesIfDue: async () => {} }))
vi.mock('../agents/availability.js', () => ({ automationModel: async () => ({ provider: 'rerun', model: 'm' }) }))
vi.mock('../agents/backups.js', () => ({ pickBackup: async () => null }))
vi.mock('../tools/builtin/computer.js', () => ({ offersComputer: () => state.computer }))
vi.mock('../agents/loader.js', () => ({ listAgentIdsOnDisk: async () => state.agentIds }))
vi.mock('../agents/registry.js', () => ({ getAgent: async (id: string) => state.agents[id] }))
vi.mock('./notify.js', () => ({ sendNotification: async () => ({ delivered: true }) }))
vi.mock('../db/repos/sessions.js', () => ({
    getSession: async (_agentId: string, id: string) => ({ id, status: 'open' }),
    isArchived: () => false,
    createSession: async (_agentId: string, title: string, _origin: unknown, source: string) => ({ id: `sess-${++state.sessions}`, title, source }),
}))
vi.mock('../schedules/loader.js', () => ({
    listSchedules: async (agentId: string) => state.schedules[agentId],
    readSchedule: async (agentId: string, slug: string) => state.schedules[agentId].find(entry => entry.slug === slug),
    markFired: state.markFired,
    deleteFiredOneOff: async () => true,
}))
vi.mock('../schedules/cron.js', async importOriginal => ({
    countedSince: (await importOriginal<typeof import('../schedules/cron.js')>()).countedSince,
    isDue: (schedule: { slug: string; lastRunAt: string | null }) => state.due.has(schedule.slug) && schedule.lastRunAt === null,
}))
vi.mock('../schedules/script-run.js', async () => {
    const { registerRunAbort, unregisterRunAbort } = await import('./run-control.js')
    return {
        routinesAllowed: () => true,
        fireScript: async (agent: { id: string }, schedule: { slug: string }, opts?: { markFired?: boolean; runId?: string }) => {
            if (opts?.markFired !== false) await state.markFired(agent.id, schedule.slug, new Date().toISOString())
            const runId = opts?.runId ?? `script-${state.scriptRuns.length + 1}`
            registerRunAbort(runId, agent.id, { script: true })
            let finish!: () => void
            const settled = new Promise<void>(r => (finish = r)).finally(() => unregisterRunAbort(runId))
            state.scriptRuns.push({ slug: schedule.slug, finish })
            return { runId, settled }
        },
    }
})
vi.mock('../db/repos/limit-resumes.js', () => ({
    listDueLimitResumes: async () => state.pausedRuns.map(({ sessionId, slug }) => ({ sessionId, runId: 'paused-run', connectionId: 'claude-sub', overrideJson: null, triggerJson: JSON.stringify({ source: 'schedule', slug, name: slug }), resumesAt: new Date().toISOString(), pausedSince: new Date().toISOString(), reason: 'limit' })),
    deleteLimitResume: async (_agentId: string, sessionId: string) => {
        await state.liftHeld
        const kept = state.pausedRuns.filter(row => row.sessionId !== sessionId)
        const lifted = kept.length < state.pausedRuns.length
        state.pausedRuns = kept
        return lifted
    },
}))
vi.mock('./headless-run.js', async () => {
    const { unregisterRunAbort } = await import('./run-control.js')
    return {
        startHeadlessRun: async (_agent: unknown, sessionId: string, _message: string, _override: unknown, trigger: unknown, { runId }: { runId: string }) => {
            if (state.launchError) {
                const err = state.launchError
                state.launchError = null
                throw err
            }
            let finish!: (o: { kind: 'done' }) => void
            const settled = new Promise<{ kind: 'done' }>(r => (finish = r))
            void settled.finally(() => unregisterRunAbort(runId))
            state.runs.push({ sessionId, trigger, runId, finish })
            return { runId, settled }
        },
    }
})

const { afterEach, beforeEach, describe, expect, it } = await import('vitest')
const { fireSchedule, startScheduler } = await import('./scheduler.js')
const { armBudgetLatch, clearBudgetLatch } = await import('./budget-latch.js')
const { logger } = await import('../lib/logger.js')
type Schedule = import('../schedules/loader.js').Schedule

function schedule(slug: string, extra: Partial<Schedule> = {}): Schedule {
    return { slug, name: `Name ${slug}`, description: '', enabled: true, cron: '* * * * *', runAt: null, timezone: null, everyWeeks: null, weeksFrom: null, lastRunAt: null, countsFrom: null, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, checkIn: false, kind: 'instruction', script: null, conversationId: null, body: `do ${slug}`, createdAt: '2026-01-01T00:00:00.000Z', ...extra }
}

const flush = async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve()
}

beforeEach(() => {
    state.agents = { on: { id: 'on', config: { enabled: true } } }
    state.computer = true
    state.launchError = null
    state.checkins = []
    state.pausedRuns = []
    state.liftHeld = Promise.resolve()
    state.markFired.mockReset()
    state.markFired.mockImplementation(async () => {})
})

afterEach(async () => {
    for (const run of state.runs.splice(0)) run.finish({ kind: 'done' })
    for (const run of state.scriptRuns.splice(0)) run.finish()
    await flush()
    clearBudgetLatch()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

// RER-1869: on a loaded machine a start took longer than a tick, and the next ticks started the routine again.
describe('one run of a routine at a time', () => {
    const fired = () => state.runs.map(run => (run.trigger as { slug: string }).slug)
    const firedOnce = (agentId: string, slug: string) => {
        state.schedules[agentId] = (state.schedules[agentId] as Schedule[]).map(entry => (entry.slug === slug ? { ...entry, lastRunAt: new Date().toISOString() } : entry))
    }
    const holdStartOf = (slug: string) => {
        let release!: () => void
        const held = new Promise<void>(r => (release = r))
        state.markFired.mockImplementation(async (agentId, firedSlug) => {
            if (firedSlug === slug) await held
            firedOnce(agentId, firedSlug)
        })
        return release
    }
    const startWith = (agentId: string, ...schedules: Schedule[]) => {
        vi.useFakeTimers()
        state.agentIds = [agentId]
        state.schedules = { [agentId]: schedules }
        state.due = new Set(schedules.map(entry => entry.slug))
        return startScheduler()
    }

    it('starts one run for two calls racing before the first has started', async () => {
        const [a, b] = await Promise.all([fireSchedule('on', schedule('race')), fireSchedule('on', schedule('race'))])

        expect(a).toEqual(b)
        expect(state.runs).toHaveLength(1)
        expect(state.markFired).toHaveBeenCalledTimes(1)
    })

    it('starts the run someone asked for when the start it joined is refused', async () => {
        armBudgetLatch()
        const due = fireSchedule('on', schedule('joined')).catch(err => err)
        const asked = fireSchedule('on', schedule('joined'), { manual: true })

        expect(await due).toMatchObject({ code: 'budget_latched' })
        expect((await asked).runId).toBe(state.runs[0].runId)
        expect(state.runs).toHaveLength(1)
    })

    it('starts a routine once however many ticks its start takes', async () => {
        const release = holdStartOf('slow')
        const stop = startWith('on', schedule('slow'))
        await vi.advanceTimersByTimeAsync(95_000)
        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()

        expect(fired()).toEqual(['slow'])
        expect(state.markFired).toHaveBeenCalledTimes(1)
    })

    it('starts a script once however many ticks its start takes', async () => {
        const release = holdStartOf('sync')
        const stop = startWith('on', schedule('sync', { kind: 'script' }))
        await vi.advanceTimersByTimeAsync(95_000)
        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()

        expect(state.scriptRuns.map(run => run.slug)).toEqual(['sync'])
    })

    // It runs in the coworker's browser, on the one screen a live run may be using.
    it('holds a routine that runs a shown task until the coworker is free', async () => {
        const task = schedule('weekly-entry', { kind: 'script', script: { runsOn: null, folder: 'shared/', timeoutSec: 300, notify: 'failures', task: { slug: 'create', values: {} } } })
        const { registerRunAbort, unregisterRunAbort } = await import('./run-control.js')
        registerRunAbort('chat-run', 'on')
        await expect(fireSchedule('on', task)).rejects.toMatchObject({ code: 'coworker_busy' })
        await expect(fireSchedule('on', task, { manual: true })).rejects.toThrow('is using its screen')
        expect(state.markFired).not.toHaveBeenCalled()
        unregisterRunAbort('chat-run')
        await fireSchedule('on', task)
        expect(state.scriptRuns.map(run => run.slug)).toEqual(['weekly-entry'])
    })

    it('wakes the Chief of Staff once for a promise however many ticks it takes', async () => {
        state.agents.foreman = { id: 'foreman', config: { enabled: true, kind: 'foreman' } }
        const release = holdStartOf('come-back')
        const stop = startWith('foreman', schedule('come-back', { checkIn: true }))
        await vi.advanceTimersByTimeAsync(95_000)
        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()

        expect(state.checkins).toEqual([{ reason: 'promise', slug: 'come-back' }])
        state.checkins = []
        await fireSchedule('foreman', schedule('come-back', { checkIn: true }))
        expect(state.checkins).toHaveLength(1)
    })

    it('waits for a run longer than its interval, then runs the late occurrence once', async () => {
        const stop = startWith('on', schedule('long'))
        await vi.advanceTimersByTimeAsync(300_000)
        expect(fired()).toEqual(['long'])

        state.markFired.mockImplementation(async (agentId, slug) => firedOnce(agentId, slug))
        state.runs[0].finish({ kind: 'done' })
        await vi.advanceTimersByTimeAsync(30_000)
        expect(fired()).toEqual(['long', 'long'])
        state.runs[1].finish({ kind: 'done' })
        await vi.advanceTimersByTimeAsync(300_000)
        stop()
        expect(fired()).toEqual(['long', 'long'])
    })

    it('does not run again a routine that ran while the list it was read in waited', async () => {
        state.computer = false
        const release = holdStartOf('slow')
        const stop = startWith('on', schedule('slow'), schedule('quick'))
        await vi.advanceTimersByTimeAsync(30_000)
        expect(fired()).toEqual(['quick'])
        state.runs[0].finish({ kind: 'done' })
        await vi.advanceTimersByTimeAsync(0)

        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()
        expect(fired()).toEqual(['quick', 'slow'])
    })

    it('keeps the screen for a routine still starting', async () => {
        const release = holdStartOf('slow')
        const stop = startWith('on', schedule('slow'), schedule('other'))
        await vi.advanceTimersByTimeAsync(60_000)
        expect(fired()).toEqual([])
        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()
        expect(fired()[0]).toBe('slow')
    })

    it('tries again at the next tick a routine whose start failed', async () => {
        vi.spyOn(logger, 'error').mockImplementation(() => undefined as never)
        state.launchError = new Error('no memory left')
        const stop = startWith('on', schedule('flaky'))
        await vi.advanceTimersByTimeAsync(0)
        expect(fired()).toEqual([])
        await vi.advanceTimersByTimeAsync(30_000)
        stop()
        expect(fired()).toEqual(['flaky'])
    })

    it('holds back a paused run while its routine runs, and carries it on after', async () => {
        const stop = startWith('on', schedule('digest'))
        state.computer = false
        state.markFired.mockImplementation(async (agentId, slug) => firedOnce(agentId, slug))
        await vi.advanceTimersByTimeAsync(0)
        state.pausedRuns = [{ sessionId: 'paused-session', slug: 'digest' }]
        await vi.advanceTimersByTimeAsync(60_000)
        expect(state.runs).toHaveLength(1)

        state.runs[0].finish({ kind: 'done' })
        await vi.advanceTimersByTimeAsync(30_000)
        stop()
        expect(state.runs.map(run => run.sessionId)).toEqual([expect.stringMatching(/^sess-/), 'paused-session'])
    })

    it('holds back a due routine while a paused run of it carries on', async () => {
        state.computer = false
        state.pausedRuns = [{ sessionId: 'paused-session', slug: 'digest' }]
        const stop = startWith('on', schedule('digest'))
        state.due.clear()
        await vi.advanceTimersByTimeAsync(0)
        expect(state.runs.map(run => run.sessionId)).toEqual(['paused-session'])

        state.due.add('digest')
        await vi.advanceTimersByTimeAsync(60_000)
        expect(state.runs).toHaveLength(1)
        expect((await fireSchedule('on', schedule('digest'), { manual: true })).sessionId).toBe('paused-session')

        state.runs[0].finish({ kind: 'done' })
        await vi.advanceTimersByTimeAsync(30_000)
        stop()
        expect(state.runs).toHaveLength(2)
    })

    it.each([
        ['was lifted meanwhile', () => void (state.pausedRuns = [])],
        ['fails to start', () => void (state.launchError = new Error('no memory left'))],
    ])('starts the run someone asked for when the paused run it joined %s', async (_case, spoil) => {
        state.computer = false
        state.pausedRuns = [{ sessionId: 'paused-session', slug: 'digest' }]
        let release!: () => void
        state.liftHeld = new Promise<void>(r => (release = r))
        const stop = startWith('on', schedule('digest'))
        state.due.clear()
        await vi.advanceTimersByTimeAsync(0)

        const asked = fireSchedule('on', schedule('digest'), { manual: true })
        spoil()
        release()
        const { runId, sessionId } = await asked
        stop()
        expect(sessionId).not.toBe('paused-session')
        expect(state.runs.map(run => run.runId)).toEqual([runId])
    })

    it('says once that a routine is still starting, without waiting for the start to end', async () => {
        const warn = vi.spyOn(logger, 'warn').mockImplementation(() => undefined as never)
        const stillStarting = () => warn.mock.calls.filter(([, message]) => message === 'routine still starting').map(([fields]) => fields)
        const release = holdStartOf('stuck')
        const stop = startWith('on', schedule('quick'), schedule('stuck'))
        state.computer = false
        await vi.advanceTimersByTimeAsync(29_000)
        expect(stillStarting()).toEqual([])
        await vi.advanceTimersByTimeAsync(120_000)
        expect(stillStarting()).toEqual([expect.objectContaining({ agent: 'on', schedule: 'stuck' })])
        release()
        await vi.advanceTimersByTimeAsync(0)
        stop()
    })
})
