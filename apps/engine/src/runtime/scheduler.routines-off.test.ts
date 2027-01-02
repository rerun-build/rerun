import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-scheduler-routines-off-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const state = vi.hoisted(() => ({
    agents: {} as Record<string, { id: string; config: { enabled: boolean; kind?: string } }>,
    schedules: {} as Record<string, unknown[]>,
    due: new Set<string>(),
    runs: [] as string[],
    checkins: [] as string[],
    setScheduleEnabled: vi.fn(async () => {}),
}))

vi.mock('../brand/brand.js', async importOriginal => ({ ...(await importOriginal<typeof import('../brand/brand.js')>()), boxHasRoutines: () => false, boxHasChiefOfStaff: () => true }))
vi.mock('../checkins/pulse.js', () => ({ runPulseIfDue: async () => {} }))
vi.mock('../checkins/settle.js', () => ({ announcePendingCheckins: async () => {} }))
vi.mock('../checkins/run.js', () => ({
    PROMISE_DAILY_CAP: 3,
    promisesInLastDay: async () => 0,
    checkinInFlight: () => false,
    checkinsOn: async () => true,
    refuseLatchedCheckin: async () => {},
    startCheckin: async (_reason: string, schedule?: { slug: string }) => {
        state.checkins.push(schedule?.slug ?? '')
        return { runId: 'checkin-run', sessionId: 'checkin-session' }
    },
}))
vi.mock('../memory/maintenance.js', () => ({ sweepMemoriesIfDue: async () => {} }))
vi.mock('../agents/availability.js', () => ({ automationModel: async () => ({ provider: 'rerun', model: 'm' }) }))
vi.mock('../tools/builtin/computer.js', () => ({ offersComputer: () => false }))
vi.mock('../agents/loader.js', () => ({ listAgentIdsOnDisk: async () => Object.keys(state.agents) }))
vi.mock('../agents/registry.js', () => ({ getAgent: async (id: string) => state.agents[id] }))
vi.mock('../schedules/loader.js', () => ({ listSchedules: async (agentId: string) => state.schedules[agentId] ?? [], readSchedule: async (agentId: string, slug: string) => (state.schedules[agentId] as Array<{ slug: string }>).find(entry => entry.slug === slug), markFired: async () => {}, deleteFiredOneOff: async () => true, setScheduleEnabled: state.setScheduleEnabled }))
vi.mock('../schedules/cron.js', () => ({ isDue: (schedule: { slug: string }) => state.due.has(schedule.slug), dueAt: () => null }))
vi.mock('./headless-run.js', () => ({
    startHeadlessRun: async (_agent: unknown, _sessionId: string, _message: string, _override: unknown, trigger: { slug: string }) => {
        state.runs.push(trigger.slug)
        return { runId: `run-${state.runs.length}`, settled: new Promise(() => {}) }
    },
}))

const { afterEach, describe, expect, it } = await import('vitest')
const { startScheduler } = await import('./scheduler.js')
const { claimRoutine, registerRunAbort } = await import('./run-control.js')
type Schedule = import('../schedules/loader.js').Schedule

function schedule(slug: string, extra: Partial<Schedule> = {}): Schedule {
    return { slug, name: `Name ${slug}`, description: '', enabled: true, cron: '* * * * *', runAt: null, timezone: null, everyWeeks: null, weeksFrom: null, lastRunAt: null, countsFrom: null, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, checkIn: false, kind: 'instruction', script: null, conversationId: null, body: `do ${slug}`, createdAt: '2026-01-01T00:00:00.000Z', ...extra }
}

afterEach(() => vi.useRealTimers())

// RER-1706: an organization that switched routines off for its client stopped them on the hub only.
describe('the scheduler with routines off', () => {
    it('runs no routine and lets each one go without catching up, while check-ins still run', async () => {
        const now = '2026-12-22T15:35:00.000Z'
        vi.useFakeTimers({ now: new Date(now) })
        state.agents = { on: { id: 'on', config: { enabled: true } }, foreman: { id: 'foreman', config: { enabled: true, kind: 'foreman' } } }
        state.schedules = {
            on: [schedule('weekly', { cron: '0 9 * * 1' }), schedule('one-off', { cron: null, runAt: now }), schedule('flagged', { checkIn: true })],
            foreman: [schedule('team-digest'), schedule('come-back', { checkIn: true }), schedule('in-the-chat', { checkIn: true, conversationId: 'chat-1' })],
        }
        state.due = new Set(['weekly', 'one-off', 'flagged', 'team-digest', 'come-back', 'in-the-chat'])

        const stop = startScheduler()
        await vi.advanceTimersByTimeAsync(0)
        stop()

        expect(state.runs).toEqual([])
        expect(state.checkins).toEqual(['come-back'])
        expect(state.setScheduleEnabled.mock.calls).toEqual(
            expect.arrayContaining([
                ['on', 'weekly', true, now],
                ['on', 'one-off', false, undefined],
                ['foreman', 'team-digest', true, now],
                // Only what runs as a check-in is kept: a coworker's routine carrying the flag, or a promise
                // made to run in its chat, is a whole turn.
                ['on', 'flagged', true, now],
                ['foreman', 'in-the-chat', true, now],
            ]),
        )
        expect(state.setScheduleEnabled).toHaveBeenCalledTimes(5)
        // Turned back on, the weekly routine waits for its next Monday rather than running at once.
        const { isDue } = await vi.importActual<typeof import('../schedules/cron.js')>('../schedules/cron.js')
        expect(isDue(schedule('weekly', { cron: '0 9 * * 1', countsFrom: now }), new Date('2026-12-22T16:00:00.000Z'))).toBe(false)
    })

    it('stops a script with no limit that was running, and lets one with a limit end', async () => {
        const script = (slug: string, timeoutSec: number) => {
            const { signal } = registerRunAbort(`run-of-${slug}`, 'on', { script: true, detached: true })
            claimRoutine(slug, { agentId: 'on', runId: `run-of-${slug}`, script: true, started: Promise.resolve({ runId: `run-of-${slug}`, sessionId: '' }) })
            return { signal, schedule: schedule(slug, { kind: 'script', script: { runsOn: null, folder: 'shared/', timeoutSec, notify: 'failures' } }) }
        }
        const bot = script('bot', 0)
        const sync = script('sync', 300)
        state.agents = { on: { id: 'on', config: { enabled: true } } }
        state.schedules = { on: [bot.schedule, sync.schedule] }
        state.due = new Set()

        const stop = startScheduler()
        await vi.waitFor(() => expect(bot.signal.aborted).toBe(true))
        stop()
        expect(sync.signal.aborted).toBe(false)
    })
})
