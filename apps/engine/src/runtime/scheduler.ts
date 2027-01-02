import { bestEffort, FOREMAN_AGENT_ID } from '@rerun/contracts'
import { automationModel } from '../agents/availability.js'
import { listAgentIdsOnDisk } from '../agents/loader.js'
import { getAgent } from '../agents/registry.js'
import { boxBrand, boxHasChiefOfStaff, boxHasRoutines, refreshBrand } from '../brand/brand.js'
import { deleteFiredOneOff, listSchedules, markFired, readSchedule, setScheduleEnabled, skipOccurrence, type Schedule } from '../schedules/loader.js'
import { buildScheduledRunMessage } from '../schedules/message.js'
import { fireScript, routinesAllowed, runsWithoutLimit } from '../schedules/script-run.js'
import { SCRIPT_RUN_SESSION_ID } from '../db/repos/runs.js'
import { countedSince, dueAt, isDue } from '../schedules/cron.js'
import { sweepHealthDataIfDue } from '../health-data/store.js'
import { sweepMemoriesIfDue } from '../memory/maintenance.js'
import { maintainBrainIfDue } from '../brain/maintenance.js'
import { announceEndingSignInsIfDue } from '../connections/claude-sign-in-end.js'
import { sweepCodexHomesIfDue } from '../connections/codex-sweep.js'
import { screenInUse } from '../desktop/screen-turn.js'
import { offersComputer } from '../tools/builtin/computer.js'
import { startHeadlessRun } from './headless-run.js'
import { resumeDueRuns } from './limit-resume.js'
import { sendNotification } from './notify.js'
import { openAutomationSession, refuseLatchedAutomation } from './automation-start.js'
import { abortRun, agentHasLiveRun, claimRoutine, claimSession, releaseRoutine, releaseSession, routineClaim, routineStarting, type StartedRun } from './run-control.js'
import { conversationBusy, CONVERSATION_GIVE_UP_MS } from './conversation-free.js'
import type { AgentRun } from './loop.js'
import type { LoadedAgent } from '../agents/types.js'
import type { ModelOverride } from '../agents/providers.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { newId, nowIso } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { PROMISE_DAILY_CAP, checkinInFlight, checkinsOn, promisesInLastDay, refuseLatchedCheckin, startCheckin } from '../checkins/run.js'
import { announcePendingCheckins } from '../checkins/settle.js'
import { runPulseIfDue } from '../checkins/pulse.js'
import { agentDisabled, checkinBusy, checkinsDisabled, conversationInUse, coworkerBusy, HttpError, promiseCapReached, screenBusy } from '../lib/errors.js'
import { logger } from '../lib/logger.js'

const TICK_MS = 30_000

type FireOptions = { markFired?: boolean; manual?: boolean }

// One run of a routine at a time: a call that finds one starting or running gets that run back. The claim
// goes with the run (`unregisterRunAbort`, `abortRun`), so a stop frees the routine even while its start hangs.
export async function fireSchedule(agentId: string, schedule: Schedule, opts?: FireOptions): Promise<StartedRun> {
    const claim = routineClaim(agentId, schedule.slug)
    if (claim) {
        if (!opts?.manual) return claim.started
        // Run now goes through what holds a schedule back: the start it joined may be refused, its own is not.
        return claim.started.catch(() => fireSchedule(agentId, schedule, opts))
    }
    const runId = newId()
    const askedAt = Date.now()
    const started = startRoutine(agentId, schedule, runId, opts)
    claimRoutine(schedule.slug, { agentId, runId, script: schedule.kind === 'script', started })
    try {
        const run = await started
        // A check-in is a run of its own, which `checkinInFlight` keeps alone.
        if (run.runId !== runId) releaseRoutine(runId)
        const startMs = Date.now() - askedAt
        if (startMs > TICK_MS) logger.warn({ agent: agentId, schedule: schedule.slug, runId: run.runId, startMs }, 'scheduled run slow to start')
        return run
    } catch (err) {
        releaseRoutine(runId)
        throw err
    }
}

async function startRoutine(agentId: string, schedule: Schedule, runId: string, opts?: FireOptions): Promise<StartedRun> {
    const agent = await getAgent(agentId)
    if (!agent.config.enabled) throw agentDisabled()
    // The chat the routine carries on comes before a check-in: the Chief of Staff answers there as any coworker.
    const conversationId = await carriedOnConversation(agentId, schedule, opts)
    if (!conversationId && agent.config.kind === 'foreman' && schedule.checkIn) return firePromise(schedule, opts)
    // A script runs no model: no budget nor subscription holds it, and no busy coworker unless it runs a shown
    // task, which takes the coworker's screen.
    if (schedule.kind === 'script') {
        if (schedule.script?.task && (agentHasLiveRun(agentId) || routineStarting(agentId, runId) || screenInUse(agentId))) throw opts?.manual ? screenBusy() : coworkerBusy()
        await fireScript(agent, schedule, { ...opts, runId })
        return { runId, sessionId: SCRIPT_RUN_SESSION_ID }
    }
    // A coworker has one screen, taken by the first of its runs to act on it, which may come well
    // after that run started. A schedule firing beside a live run (a chat, a call from another
    // coworker) would race it for the screen, so it stays due and fires on the tick after that run.
    if (!opts?.manual && (agentHasLiveRun(agentId) || routineStarting(agentId, runId)) && offersComputer(agent.config)) throw coworkerBusy()
    // Resolved before markFired so a budget or subscription skip leaves the schedule due: it resumes
    // on the first tick after the latch clears, with no session, no run and no notification meanwhile.
    const override = await automationModel(agent, schedule, 'schedule')
    if (!opts?.manual) await refuseLatchedAutomation(override, agent.config.backups)
    // Stamped before the launch, not after: a schedule whose run preparation keeps throwing would
    // otherwise stay due forever and re-fire on every 30s tick. The trade-off is at-most-once — a
    // crash mid-run costs that occurrence instead of replaying work that may already be done.
    const stamped = opts?.markFired !== false
    const firedAt = nowIso()
    const conversation = conversationId ? claimConversation(conversationId, runId, opts) : null
    const { sessionId, settled } = await startScheduledRun(agent, schedule, override, runId, conversation, stamped ? firedAt : null)
    logger.info({ agent: agentId, schedule: schedule.slug, runId, session: sessionId }, conversation ? 'scheduled run fired in its conversation' : 'scheduled run fired')

    // `settled` always resolves; `result.finishReason` does not when a provider stream hangs.
    // A one-off that did its job leaves the list. One that failed, was cancelled or stopped on a
    // question stays, switched off, so its outcome is still there to read and run again.
    void settled.then(async outcome => {
        if (outcome.kind === 'error') logger.error({ agent: agentId, schedule: schedule.slug, err: outcome.error }, 'scheduled run failed')
        if (outcome.kind !== 'done' || outcome.awaitingHuman || !stamped || !schedule.runAt) return
        try {
            if (await deleteFiredOneOff(agentId, schedule, firedAt)) logger.info({ agent: agentId, schedule: schedule.slug }, 'one-off schedule deleted after its run')
        } catch (err) {
            logger.warn({ agent: agentId, schedule: schedule.slug, err }, 'one-off schedule delete failed')
        }
    })

    return { runId, sessionId }
}

// The chat a routine created there carries on, while it is still there (RER-1186). A busy one keeps the
// routine due: it runs on the first tick after the turn, and nothing is lost if the engine restarts
// meanwhile. One deleted, archived, or busy for longer than a conversation is waited on, and Run now
// on a busy one, fall back on a thread of its own.
async function carriedOnConversation(agentId: string, schedule: Schedule, opts?: { manual?: boolean }): Promise<string | null> {
    if (schedule.kind !== 'instruction' || !schedule.conversationId) return null
    const session = await getSession(agentId, schedule.conversationId)
    if (!session || isArchived(session)) return null
    if (!(await conversationBusy(agentId, session.id))) return session.id
    if (opts?.manual) return null
    const due = dueAt(schedule, new Date())
    if (due && Date.now() - due.getTime() > CONVERSATION_GIVE_UP_MS) return null
    throw conversationInUse()
}

// Claimed after the awaits that follow the busy check: a chat message sent meanwhile wins, and the
// routine waits for it in turn. Null, on a Run now, opens a thread of its own instead.
function claimConversation(sessionId: string, runId: string, opts?: { manual?: boolean }): string | null {
    if (!claimSession(sessionId, runId)) return sessionId
    if (opts?.manual) return null
    throw conversationInUse()
}

async function startScheduledRun(agent: LoadedAgent, schedule: Schedule, override: ModelOverride, runId: string, conversation: string | null, firedAt: string | null): Promise<AgentRun & { sessionId: string }> {
    try {
        if (firedAt) await markFired(agent.id, schedule.slug, firedAt)
        const sessionId = conversation ?? (await openAutomationSession(agent.id, 'schedule', schedule.slug, { message: `Scheduled run: ${schedule.name}`, title: schedule.name })).id
        const run = await startHeadlessRun(agent, sessionId, buildScheduledRunMessage(schedule), override, { source: 'schedule', slug: schedule.slug, name: schedule.name, ...(conversation ? { inConversation: true, ...(schedule.runAt ? { oneOff: true as const } : {}) } : {}) }, { runId })
        return { ...run, sessionId }
    } catch (err) {
        if (conversation) releaseSession(runId)
        throw err
    }
}

// A routine the Chief of Staff set itself to come back to something: a check-in. A recurring one
// is under a daily cap, and a capped or switched-off occurrence is spent, so it does not fire on
// every tick. One set for a given time is what the person was told to expect: it is never capped,
// a recurring promise every few minutes would otherwise take the day's check-ins from it (RER-814).
// One that only has to wait stays due: for the check-in already running, which would answer in its
// place without ever reading what was promised, or for the credit or the subscription to come back.
async function firePromise(schedule: Schedule, opts?: FireOptions): Promise<StartedRun> {
    if (checkinInFlight()) throw checkinBusy()
    if (!opts?.manual) {
        const refusal = await spentPromise(schedule)
        if (refusal) {
            await skipOccurrence(FOREMAN_AGENT_ID, schedule.slug, nowIso())
            throw refusal
        }
        await refuseLatchedCheckin(schedule)
    }
    if (opts?.markFired !== false) await markFired(FOREMAN_AGENT_ID, schedule.slug, nowIso())
    return startCheckin('promise', schedule, { manual: opts?.manual })
}

async function spentPromise(schedule: Schedule): Promise<HttpError | null> {
    if (!(await checkinsOn())) return checkinsDisabled()
    const capped = !schedule.runAt && (await promisesInLastDay()) >= PROMISE_DAILY_CAP
    return capped ? promiseCapReached() : null
}

const SKIP_REASONS: Record<string, string> = {
    promise_cap: 'promises of the Chief of Staff capped for the day',
    checkins_disabled: 'check-ins of the Chief of Staff switched off',
    budget_latched: 'rerun budget latched',
    coworker_busy: 'another run of the coworker is live',
    checkin_busy: 'the Chief of Staff is already checking in',
    subscription_limited: 'subscription limit latched',
    conversation_busy: 'the conversation it carries on is busy',
}

// A due schedule that cannot start on credit or on the subscription stays due and is tried again at
// every tick: the hub hears of it once per occurrence, the occurrence being what it was due after.
const SKIPS_TOLD = new Set(['budget_latched', 'subscription_limited'])
const toldSkips = new Map<string, string>()

function tellSkip(agentId: string, schedule: Schedule, code: string): void {
    if (!SKIPS_TOLD.has(code)) return
    const occurrence = schedule.runAt ?? countedSince(schedule)
    const key = `${agentId}:${schedule.slug}`
    if (toldSkips.get(key) === occurrence) return
    toldSkips.set(key, occurrence)
    bestEffort(sendNotification({ event: 'agent.schedule.skipped', kind: 'info', agentId, message: code, title: schedule.name, source: 'schedule', metadata: { scheduleSlug: schedule.slug, reason: code, occurrence } }), 'schedule skip notification failed', { agent: agentId, schedule: schedule.slug })
}

async function fire(agentId: string, schedule: Schedule): Promise<void> {
    try {
        await fireSchedule(agentId, schedule)
    } catch (err) {
        const code = err instanceof HttpError ? err.code : undefined
        const skipReason = code ? SKIP_REASONS[code] : undefined
        if (code && skipReason) {
            logger.debug({ agent: agentId, schedule: schedule.slug }, `scheduled run skipped: ${skipReason}`)
            tellSkip(agentId, schedule, code)
            return
        }
        logger.error({ agent: agentId, schedule: schedule.slug, err }, 'scheduled run failed')
    }
}

// A routine due while its organization has routines off is let go rather than kept for later: a
// recurring one waits for its next time from now, a one-off is switched off. Turned back on, nothing
// catches up on what was missed. A check-in is the Chief of Staff's own promise, not a routine.
// What `fireSchedule` runs as a check-in: a promise of the Chief of Staff outside the conversation it
// was made in. One run in the chat would be a whole turn, a routine like any other.
const keptPromise = (kind: string | undefined, schedule: Schedule): boolean => schedule.checkIn && kind === 'foreman' && !schedule.conversationId

// One coworker's routines fire in turn, and one start that drags on holds the rest of its list back while
// the next ticks go on with them: each is read again when its turn comes, or it would run a second time.
async function stillDue(agentId: string, slug: string, now: Date): Promise<Schedule | null> {
    const schedule = await readSchedule(agentId, slug).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'ENOENT') logger.warn({ agent: agentId, schedule: slug, err }, 'reading a due routine again failed')
        return null
    })
    return schedule && isDue(schedule, now) && !routineClaim(agentId, slug) ? schedule : null
}

async function letGo(agentId: string, schedule: Schedule, now: Date): Promise<void> {
    logger.debug({ agent: agentId, schedule: schedule.slug }, 'scheduled run skipped: routines are off for this workspace')
    await setScheduleEnabled(agentId, schedule.slug, !schedule.runAt, schedule.runAt ? undefined : now.toISOString()).catch(err => logger.warn({ agent: agentId, schedule: schedule.slug, err }, 'letting go of a routine failed'))
}

async function tick(): Promise<void> {
    const now = new Date()
    // Only a run that starts asks the hub otherwise, and with routines off none does: the switch is
    // read here too, and holds from the next tick. Only an organization switches it off, and a machine
    // that joins one hears of it from the first run that starts there.
    if (boxBrand().whiteLabel) void refreshBrand()
    const routinesOn = boxHasRoutines()
    let agentIds: string[]
    try {
        agentIds = await listAgentIdsOnDisk()
    } catch (err) {
        logger.error({ err }, 'scheduler tick failed to list agents')
        return
    }
    void announcePendingCheckins().catch(err => logger.warn({ err }, 'check-in announcements failed'))
    void runPulseIfDue(now)
    void sweepMemoriesIfDue(agentIds)
    void maintainBrainIfDue()
    void sweepCodexHomesIfDue()
    void announceEndingSignInsIfDue(now.getTime())
    void sweepHealthDataIfDue()
    for (const agentId of agentIds) {
        // A switched-off agent normally has its schedules paused too, so this only catches the
        // case where the host could not reach the box at the time. Skipping here rather than
        // letting fireSchedule throw keeps the tick from logging an error every 30 seconds.
        const agent = await getAgent(agentId).catch(() => null)
        if (!agent?.config.enabled) continue
        // Never due while it runs: nothing below would let go of it.
        if (!routinesAllowed(agent.config.kind)) bestEffort(stopScriptsWithoutLimit(agentId), 'scripts not stopped with the routines off', { agent: agentId })
        // A machine whose organization gave it no Chief of Staff: what it scheduled before stays asleep.
        if (agent.config.kind === 'foreman' && !boxHasChiefOfStaff()) continue
        void resumeDueRuns(agentId, startHeadlessRun, now).catch(err => logger.warn({ agent: agentId, err }, 'reading the paused runs failed'))

        let schedules: Schedule[]
        try {
            schedules = await listSchedules(agentId)
        } catch (err) {
            logger.error({ agent: agentId, err }, 'scheduler failed to load schedules')
            continue
        }
        // One coworker's schedules fire one after the other: two due together would each find the other
        // starting in the busy check of `startRoutine`, and could both stand down. Coworkers still fire
        // beside each other.
        void (async () => {
            for (const listed of schedules) {
                if (!isDue(listed, now)) continue
                const schedule = await stillDue(agentId, listed.slug, now)
                if (!schedule) continue
                if (routinesOn || keptPromise(agent.config.kind, schedule)) await fire(agentId, schedule)
                else await letGo(agentId, schedule, now)
            }
        })()
    }
}

// A script with no limit has no end of its own to wait for: switched off or deleted, it stops, and a new
// command or folder starts it again at once. Any other script runs to its end as it was fired.
export async function followScriptChange(agentId: string, slug: string, previous: Schedule | null, next: Schedule | null): Promise<void> {
    if (!previous || !runsWithoutLimit(previous) || !routineClaim(agentId, slug)) return
    const kept = next !== null && runsWithoutLimit(next) && !(previous.enabled && !next.enabled)
    if (kept && next.body === previous.body && next.script?.folder === previous.script?.folder) return
    await withKeyedLock(`script-change:${agentId}:${slug}`, async () => {
        const claim = routineClaim(agentId, slug)
        if (!claim) return
        await claim.started.catch(() => {})
        await abortRun(claim.runId)
        if (!kept) return
        // Read again: another edit may have landed while the old one stopped.
        const latest = await readSchedule(agentId, slug)
        if (runsWithoutLimit(latest)) await fireSchedule(agentId, latest, { markFired: false, manual: true })
    })
}

// Those of a coworker or of a workspace whose routines were switched off. Back on, each starts again at its next time.
export async function stopScriptsWithoutLimit(agentId: string): Promise<void> {
    for (const schedule of await listSchedules(agentId)) await followScriptChange(agentId, schedule.slug, schedule, null)
}

export function startScheduler(): () => void {
    void tick()
    const timer = setInterval(() => void tick(), TICK_MS)
    return () => clearInterval(timer)
}
