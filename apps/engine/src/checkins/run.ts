import { DAY_MS, FOREMAN_AGENT_ID, type CheckinReason } from '@rerun/contracts'
import { and, eq, gte } from 'drizzle-orm'
import { automationModel } from '../agents/availability.js'
import type { ModelOverride } from '../agents/providers.js'
import type { LoadedAgent } from '../agents/types.js'
import { getAgent } from '../agents/registry.js'
import { checkinsEnabled } from '../config/env.js'
import { listMembers } from '../db/repos/members.js'
import { createSession } from '../db/repos/sessions.js'
import { runs } from '../db/schema.js'
import { getSystemDb } from '../db/systemDb.js'
import { checkinsDisabled } from '../lib/errors.js'
import { logger } from '../lib/logger.js'
import { refuseLatchedAutomation } from '../runtime/automation-start.js'
import { startHeadlessRun } from '../runtime/headless-run.js'
import type { Schedule } from '../schedules/loader.js'
import { fetchCheckinBrief } from './brief.js'
import { listReports, parseCheckinLog, writeCheckinLog } from './log.js'
import { buildCheckinMessage } from './message.js'

const CHECKIN_SLUG = 'checkin'
const CHECKIN_NAME = 'Check-in'

export type StartedCheckin = { runId: string; sessionId: string }

// One check-in at a time: a pulse and a promise due on the same tick would read the same workspace
// twice and could both decide to speak.
let inFlight: Promise<StartedCheckin> | null = null
let running: StartedCheckin | null = null

export function checkinInFlight(): boolean {
    return running !== null || inFlight !== null
}

export function runningCheckinId(): string | null {
    return running?.runId ?? null
}

type Promised = Pick<Schedule, 'slug' | 'name' | 'body' | 'connectionId' | 'model'>

// A session nobody is told about: it only ever shows once the check-in decided to speak. The run
// is the Chief of Staff's, on the read-only brief of a check-in. `schedule` is the routine that asked
// for it, when the reason is a promise, and `manual` says a person pressed Run now on that routine.
export async function startCheckin(reason: CheckinReason, schedule?: Promised, opts?: { manual?: boolean }): Promise<StartedCheckin> {
    if (running) return running
    if (inFlight) return inFlight
    inFlight = launch(reason, schedule, reason === 'manual' || opts?.manual === true).finally(() => {
        inFlight = null
    })
    return inFlight
}

function modelOf(foreman: LoadedAgent, schedule: Promised | undefined): Promise<ModelOverride> {
    const pinned = schedule?.model ? schedule : foreman.config.proactive
    return automationModel(foreman, { slug: schedule?.slug ?? CHECKIN_SLUG, connectionId: pinned.connectionId, model: pinned.model }, 'checkin')
}

// Asked before a promise is stamped as fired, so one the credit or the subscription holds back stays
// due like any schedule.
export async function refuseLatchedCheckin(schedule: Promised): Promise<void> {
    const foreman = await getAgent(FOREMAN_AGENT_ID)
    await refuseLatchedAutomation(await modelOf(foreman, schedule), foreman.config.backups)
}

function canCheckIn(foreman: LoadedAgent): boolean {
    return checkinsEnabled() && foreman.config.proactive.enabled && foreman.config.enabled
}

export async function checkinsOn(): Promise<boolean> {
    return canCheckIn(await getAgent(FOREMAN_AGENT_ID))
}

async function launch(reason: CheckinReason, schedule: Promised | undefined, manual: boolean): Promise<StartedCheckin> {
    const foreman = await getAgent(FOREMAN_AGENT_ID)
    if (!canCheckIn(foreman)) throw checkinsDisabled()
    const slug = schedule?.slug ?? CHECKIN_SLUG
    const name = schedule?.name ?? CHECKIN_NAME
    const override = await modelOf(foreman, schedule)
    // Nobody asked for an automatic one: it waits for the credit or the subscription to come back,
    // with nothing created meanwhile. Someone who pressed the button is told why instead.
    if (!manual) await refuseLatchedAutomation(override, foreman.config.backups)

    const [brief, members, reports] = await Promise.all([fetchCheckinBrief(reason), listMembers().catch(() => []), listReports().catch(() => [])])
    const session = await createSession(FOREMAN_AGENT_ID, `${CHECKIN_SLUG}: ${slug}`, undefined, 'schedule')
    const message = buildCheckinMessage({ slug, name, reason, members, promise: schedule?.body, reports })
    const { runId, settled } = await startHeadlessRun({ ...foreman, brief }, session.id, message, override, { source: 'checkin', slug, name, reason })
    await writeCheckinLog(runId, { reason }).catch(err => logger.warn({ err, runId }, 'check-in log write failed'))
    const started = { runId, sessionId: session.id }
    running = started
    logger.info({ reason, slug, runId, session: session.id }, 'check-in started')
    void settled.finally(() => {
        if (running?.runId === runId) running = null
    })
    return started
}

// What its recurring routines can wake it for in a day, whatever they say: a promise is a check-in,
// and a check-in costs the workspace a run of the model. One set for a given time counts here but is
// never held back.
export const PROMISE_DAILY_CAP = 3

export async function promisesInLastDay(now = Date.now()): Promise<number> {
    const { db } = await getSystemDb(FOREMAN_AGENT_ID)
    const rows = await db
        .select({ checkinJson: runs.checkinJson })
        .from(runs)
        .where(and(eq(runs.triggerSource, 'checkin'), gte(runs.startedAt, new Date(now - DAY_MS).toISOString())))
    return rows.filter(row => parseCheckinLog(row.checkinJson)?.reason === 'promise').length
}
