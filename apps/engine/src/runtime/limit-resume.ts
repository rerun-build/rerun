import type { ModelOverride } from '../agents/providers.js'
import { getAgent } from '../agents/registry.js'
import type { LoadedAgent } from '../agents/types.js'
import { planLimitsReaderOf } from '../connections/plan-limit-readers.js'
import { planLimitLatchEndsAt } from '../connections/plan-limits.js'
import { findConnection } from '../connections/registry.js'
import type { LoadedConnection } from '../connections/types.js'
import { getRun } from '../db/repos/runs.js'
import { deleteLimitResume, listDueLimitResumes, saveLimitResume, type LimitResumeReason, type LimitResumeRow } from '../db/repos/limit-resumes.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { settledWithin } from '../lib/abort.js'
import { conversationInUse, HttpError } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { offersComputer } from '../tools/builtin/computer.js'
import type { RunTrigger } from './context.js'
import type { startHeadlessRun } from './headless-run.js'
import { CUSTOM_RETRY, isScheduledSource, RUN_ERROR_CODES } from '@rerun/contracts'
import { wakeRights } from './person-access.js'
import { emitRunTerminal } from './run-events.js'
import { agentHasLiveRun, claimRoutine, claimSession, releaseRunClaims, routineClaim, routineStarting, sessionClaim, type StartedRun } from './run-control.js'

// A run on a spent subscription with no backup free waits for the plan to come back instead of
// failing, and carries on by itself once it has. A plan that stays out this long ends it after all.
export const LIMIT_PAUSE_MAX_MS = 7 * 24 * 60 * 60_000

// The reading the refused run's teardown started: the reset time it brings is the hour the run waits for.
const PLAN_READ_WAIT_MS = 8_000

const PROBE_FALLBACK_MS = 30 * 60_000

// A routine whose endpoint failed every attempt its owner set tries again this much later, and ends
// on the error once the endpoint has stayed away this long since the first failure (RER-1514).
export const TRANSIENT_RETRY_DELAY_MS = CUSTOM_RETRY.later.everyMinutes * 60_000
export const TRANSIENT_PAUSE_MAX_MS = CUSTOM_RETRY.later.forMinutes * 60_000

// Which runs wait: someone in the chat, a schedule, a webhook. A coworker another one called is
// awaited by its caller, a check-in only suggests, and the end of a job is told once.
export function pausesOnLimit(trigger: RunTrigger): boolean {
    return (trigger.source === 'chat' && trigger.calledBy === undefined) || isScheduledSource(trigger.source)
}

export function withinLimitPause(pausedSince: string, now = Date.now(), reason: LimitResumeReason = 'limit'): boolean {
    return now - Date.parse(pausedSince) < (reason === 'transient' ? TRANSIENT_PAUSE_MAX_MS : LIMIT_PAUSE_MAX_MS)
}

// A run someone waits on in the chat sees the error and can retry it: only a routine or a webhook,
// which nobody watches, waits for the endpoint to come back.
export function pausesOnPassingFailure(trigger: RunTrigger): boolean {
    return isScheduledSource(trigger.source)
}

function readPlanLimitsNow(connection: LoadedConnection): Promise<void> {
    const reader = planLimitsReaderOf(connection.config.provider)
    return reader ? (reader.pending(connection.id) ?? reader.refresh(connection)) : Promise.resolve()
}

// `connectionIds`: every subscription the turn ran out on, the one it asked for and the backups it
// moved to. `override` is what the turn asked for: once back, the run is served like any other, on
// that plan if it is back or on a backup free by then.
// `modelOf` names the model a plan refused, where it is known: on a Google AI plan only its part of the plan is waited for.
export type LimitPause = { agentId: string; sessionId: string; runId: string; connectionIds: string[]; modelOf?: Record<string, string>; override: ModelOverride | undefined; trigger: RunTrigger; pausedSince: string }

// Written before the run lets go of the conversation, so a message sent right after it finds the
// pause and lifts it. Returns the hour the run carries on at: the first of those plans to come back.
export async function pauseForLimit(pause: LimitPause): Promise<string> {
    const connections = (await Promise.all(pause.connectionIds.map(id => findConnection(id)))).filter(connection => connection !== null)
    await settledWithin(Promise.all(connections.map(readPlanLimitsNow)), PLAN_READ_WAIT_MS)
    const first = pause.connectionIds
        .map(id => ({ id, endsAt: planLimitLatchEndsAt(id, pause.modelOf?.[id]) }))
        .filter((latch): latch is { id: string; endsAt: number } => latch.endsAt !== null)
        .sort((a, b) => a.endsAt - b.endsAt)[0]
    const resumesAt = new Date(first?.endsAt ?? Date.now() + PROBE_FALLBACK_MS).toISOString()
    await savePause(pause, first?.id ?? pause.connectionIds[0], resumesAt, 'limit')
    return resumesAt
}

// The endpoint failed every attempt its owner set: the routine runs again a little later.
export async function pauseForRetry(pause: LimitPause, now = Date.now()): Promise<string> {
    const resumesAt = new Date(now + TRANSIENT_RETRY_DELAY_MS).toISOString()
    await savePause(pause, pause.connectionIds[0], resumesAt, 'transient')
    return resumesAt
}

async function savePause(pause: LimitPause, connectionId: string, resumesAt: string, reason: LimitResumeReason): Promise<void> {
    await saveLimitResume(pause.agentId, {
        sessionId: pause.sessionId,
        runId: pause.runId,
        connectionId,
        overrideJson: pause.override ? JSON.stringify(pause.override) : null,
        // The person's token stays in memory: carried on hours later, the run names them on its calls to the hub.
        triggerJson: JSON.stringify(pause.trigger, (key, value: unknown) => (key === 'hubToken' ? undefined : value)),
        resumesAt,
        pausedSince: pause.pausedSince,
        reason,
    })
}

// Anything else the conversation runs (a message, a switch to another model, a retry) takes the
// paused run's place.
export async function forgetLimitResume(agentId: string, sessionId: string): Promise<boolean> {
    const lifted = await deleteLimitResume(agentId, sessionId)
    if (lifted) logger.info({ agent: agentId, session: sessionId }, 'paused run lifted by a new run of the conversation')
    return lifted
}

export type LimitResume = { pausedSince: string }

async function resume(agentId: string, row: LimitResumeRow, start: typeof startHeadlessRun): Promise<void> {
    const session = await getSession(agentId, row.sessionId)
    if (!session || isArchived(session)) {
        await deleteLimitResume(agentId, row.sessionId)
        return
    }
    const trigger = JSON.parse(row.triggerJson) as RunTrigger
    // A pause the coworker was switched off through, or an engine restored weeks later: the plan
    // stayed out too long for the turn to make sense, it ends on the limit after all.
    if (!withinLimitPause(row.pausedSince, Date.now(), row.reason)) {
        if (await deleteLimitResume(agentId, row.sessionId)) await giveUp(agentId, row, trigger)
        return
    }
    if (sessionClaim(row.sessionId)) return
    const rights = await wakeRights(agentId, trigger)
    if (rights.state === 'unanswered') return
    if (rights.state === 'refused') {
        if (await deleteLimitResume(agentId, row.sessionId)) await giveUp(agentId, row, trigger, 'its person may not have this coworker work')
        return
    }
    const agent = await getAgent(agentId)
    const runId = newId()
    // Like a schedule: a coworker's screen is taken by its first run to act on it.
    if ((agentHasLiveRun(agentId) || routineStarting(agentId, runId)) && offersComputer(agent.config)) return
    // Its routine may be running its next occurrence: the paused one waits for a tick after it.
    if (trigger.source === 'schedule' && routineClaim(agentId, trigger.slug)) return
    if (claimSession(row.sessionId, runId)) return
    const started = carryOn(agent, row, rights.trigger, runId, start)
    if (trigger.source === 'schedule') claimRoutine(trigger.slug, { agentId, runId, script: false, started })
    try {
        await started
    } catch (err) {
        releaseRunClaims(runId)
        if (err instanceof HttpError && err.code === 'conversation_busy') return
        throw err
    }
}

async function carryOn(agent: LoadedAgent, row: LimitResumeRow, trigger: RunTrigger, runId: string, start: typeof startHeadlessRun): Promise<StartedRun> {
    // The row is the lock: one a message lifted, or another pass resumed, since it was read stays lifted.
    if (!(await deleteLimitResume(agent.id, row.sessionId))) throw conversationInUse()
    const override = row.overrideJson ? (JSON.parse(row.overrideJson) as ModelOverride) : undefined
    await start(agent, row.sessionId, '', override, trigger, { runId, resume: { pausedSince: row.pausedSince } })
    logger.info({ agent: agent.id, session: row.sessionId, run: runId, pausedRun: row.runId, reason: row.reason }, row.reason === 'transient' ? 'paused run resumed, trying the endpoint again' : 'paused run resumed after the plan reset')
    return { runId, sessionId: row.sessionId }
}

// The paused run told the hub it carries on: it now ends for good, so the conversation shows what stopped it.
async function giveUp(agentId: string, row: LimitResumeRow, trigger: RunTrigger, why = row.reason === 'transient' ? 'the endpoint stayed away too long' : 'the plan stayed out too long'): Promise<void> {
    const paused = await getRun(agentId, row.runId).catch(() => undefined)
    const transient = row.reason === 'transient'
    logger.info({ agent: agentId, session: row.sessionId, pausedRun: row.runId, pausedSince: row.pausedSince, reason: row.reason }, `paused run given up, ${why}`)
    const error = paused?.error ?? (transient ? 'The endpoint did not answer' : 'Subscription usage limit reached')
    await emitRunTerminal({ agentId, sessionId: row.sessionId, runId: row.runId, trigger, kind: 'error', cancelled: false, error, errorCode: transient ? RUN_ERROR_CODES.unavailable : RUN_ERROR_CODES.usageLimit, stepCount: 0, provider: paused?.provider ?? undefined, model: paused?.model ?? undefined })
}

export async function resumeDueRuns(agentId: string, start: typeof startHeadlessRun, now = new Date()): Promise<void> {
    const due = await listDueLimitResumes(agentId, now.toISOString())
    for (const row of due) await resume(agentId, row, start).catch(err => logger.warn({ agent: agentId, session: row.sessionId, err }, 'paused run did not resume'))
}
