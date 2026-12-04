import type { ModelOverride } from '../agents/providers.js'
import { getAgent } from '../agents/registry.js'
import { pendingClaudePlanLimits, refreshClaudePlanLimits } from '../connections/claude-plan-limits.js'
import { refreshCodexPlanLimits } from '../connections/codex-plan-limits.js'
import { refreshGrokPlanLimits } from '../connections/grok-plan-limits.js'
import { refreshOpencodePlanLimits } from '../connections/opencode-plan-limits.js'
import { planLimitLatchEndsAt } from '../connections/plan-limits.js'
import { findConnection } from '../connections/registry.js'
import type { LoadedConnection } from '../connections/types.js'
import { getRun } from '../db/repos/runs.js'
import { deleteLimitResume, listDueLimitResumes, saveLimitResume, type LimitResumeRow } from '../db/repos/limit-resumes.js'
import { getSession, isArchived } from '../db/repos/sessions.js'
import { settledWithin } from '../lib/abort.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { offersComputer } from '../tools/builtin/computer.js'
import type { RunTrigger } from './context.js'
import type { startHeadlessRun } from './headless-run.js'
import { RUN_ERROR_CODES } from './provider-errors.js'
import { emitRunTerminal } from './run-events.js'
import { agentHasLiveRun, claimSession, releaseSession, sessionClaim } from './run-control.js'

// A run on a spent subscription with no backup free waits for the plan to come back instead of
// failing, and carries on by itself once it has. A plan that stays out this long ends it after all.
export const LIMIT_PAUSE_MAX_MS = 7 * 24 * 60 * 60_000

// The reading the refused run's teardown started: the reset time it brings is the hour the run waits for.
const PLAN_READ_WAIT_MS = 8_000

const PROBE_FALLBACK_MS = 30 * 60_000

// Which runs wait: someone in the chat, a schedule, a webhook. A coworker another one called is
// awaited by its caller, a check-in only suggests, and the end of a job is told once.
export function pausesOnLimit(trigger: RunTrigger): boolean {
    return (trigger.source === 'chat' && trigger.calledBy === undefined) || trigger.source === 'schedule' || trigger.source === 'trigger'
}

export function withinLimitPause(pausedSince: string, now = Date.now()): boolean {
    return now - Date.parse(pausedSince) < LIMIT_PAUSE_MAX_MS
}

function readPlanLimitsNow(connection: LoadedConnection): Promise<void> {
    switch (connection.config.provider) {
        case 'codex':
            return refreshCodexPlanLimits(connection)
        case 'opencode':
            return refreshOpencodePlanLimits(connection)
        case 'grok':
            return refreshGrokPlanLimits(connection)
        case 'claude':
            return pendingClaudePlanLimits(connection.id) ?? refreshClaudePlanLimits(connection)
        default:
            return Promise.resolve()
    }
}

// `connectionIds`: every subscription the turn ran out on, the one it asked for and the backups it
// moved to. `override` is what the turn asked for: once back, the run is served like any other, on
// that plan if it is back or on a backup free by then.
export type LimitPause = { agentId: string; sessionId: string; runId: string; connectionIds: string[]; override: ModelOverride | undefined; trigger: RunTrigger; pausedSince: string }

// Written before the run lets go of the conversation, so a message sent right after it finds the
// pause and lifts it. Returns the hour the run carries on at: the first of those plans to come back.
export async function pauseForLimit(pause: LimitPause): Promise<string> {
    const connections = (await Promise.all(pause.connectionIds.map(id => findConnection(id)))).filter(connection => connection !== null)
    await settledWithin(Promise.all(connections.map(readPlanLimitsNow)), PLAN_READ_WAIT_MS)
    const first = pause.connectionIds
        .map(id => ({ id, endsAt: planLimitLatchEndsAt(id) }))
        .filter((latch): latch is { id: string; endsAt: number } => latch.endsAt !== null)
        .sort((a, b) => a.endsAt - b.endsAt)[0]
    const resumesAt = new Date(first?.endsAt ?? Date.now() + PROBE_FALLBACK_MS).toISOString()
    await saveLimitResume(pause.agentId, {
        sessionId: pause.sessionId,
        runId: pause.runId,
        connectionId: first?.id ?? pause.connectionIds[0],
        overrideJson: pause.override ? JSON.stringify(pause.override) : null,
        triggerJson: JSON.stringify(pause.trigger),
        resumesAt,
        pausedSince: pause.pausedSince,
    })
    return resumesAt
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
    if (!withinLimitPause(row.pausedSince)) {
        if (await deleteLimitResume(agentId, row.sessionId)) await giveUp(agentId, row, trigger)
        return
    }
    if (sessionClaim(row.sessionId)) return
    const agent = await getAgent(agentId)
    // Like a schedule: a coworker's screen is taken by its first run to act on it.
    if (agentHasLiveRun(agentId) && offersComputer(agent.config)) return
    const runId = newId()
    if (claimSession(row.sessionId, runId)) return
    try {
        // The row is the lock: one a message lifted, or another pass resumed, since it was read stays lifted.
        if (!(await deleteLimitResume(agentId, row.sessionId))) {
            releaseSession(runId)
            return
        }
        const override = row.overrideJson ? (JSON.parse(row.overrideJson) as ModelOverride) : undefined
        await start(agent, row.sessionId, '', override, trigger, { runId, resume: { pausedSince: row.pausedSince } })
        logger.info({ agent: agentId, session: row.sessionId, run: runId, pausedRun: row.runId }, 'paused run resumed after the plan reset')
    } catch (err) {
        releaseSession(runId)
        throw err
    }
}

// The paused run told the hub it carries on: it now ends for good, so the conversation shows the limit.
async function giveUp(agentId: string, row: LimitResumeRow, trigger: RunTrigger): Promise<void> {
    const paused = await getRun(agentId, row.runId).catch(() => undefined)
    logger.info({ agent: agentId, session: row.sessionId, pausedRun: row.runId, pausedSince: row.pausedSince }, 'paused run given up, the plan stayed out too long')
    await emitRunTerminal({ agentId, sessionId: row.sessionId, runId: row.runId, trigger, kind: 'error', cancelled: false, error: paused?.error ?? 'Subscription usage limit reached', errorCode: RUN_ERROR_CODES.usageLimit, stepCount: 0, provider: paused?.provider ?? undefined, model: paused?.model ?? undefined })
}

export async function resumeDueRuns(agentId: string, start: typeof startHeadlessRun, now = new Date()): Promise<void> {
    const due = await listDueLimitResumes(agentId, now.toISOString())
    for (const row of due) await resume(agentId, row, start).catch(err => logger.warn({ agent: agentId, session: row.sessionId, err: String(err) }, 'paused run did not resume'))
}
