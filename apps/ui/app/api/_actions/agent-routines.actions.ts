'use server'

import { keepVisible, requireLightSessionActor, visibleAgentIds } from '@/app/api/_auth/access'
import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { withAutomationRoute, type SmartRoutingAsk } from '@/app/api/_services/automation-route.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { renameDropped } from '@/app/api/_services/coworker-details.service'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { followCoworker, participantIdOf } from '@/app/api/_services/notification-audience.service'
import { getServerSession } from '@/supabase/session/getServerSession'
import {
    type ScheduleCreateParams,
    type ScheduleUpdateParams,
    type TriggerCreateParams,
    type TriggerUpdateParams,
    listTriggers as engineListTriggers,
    getTrigger as engineGetTrigger,
    createTrigger as engineCreateTrigger,
    updateTrigger as engineUpdateTrigger,
    deleteTrigger as engineDeleteTrigger,
    rotateTriggerToken as engineRotateTriggerToken,
    createSchedule as engineCreateSchedule,
    deleteSchedule as engineDeleteSchedule,
    getAgent as engineGetAgent,
    getRun as engineGetRun,
    getSchedule as engineGetSchedule,
    supportsForemanCoworker,
    supportsScheduleRename,
    supportsScriptRoutines,
    supportsScheduleWeeks,
    supportsTriggerJwt,
    listRuns as engineListRuns,
    listSchedules as engineListSchedules,
    listSessions as engineListSessions,
    updateSchedule as engineUpdateSchedule,
    runScheduleNow as engineRunScheduleNow,
} from '@/lib/engine/client'
import { type ParsedSchedule, parseSchedule } from '@/lib/ai/parse-schedule'
import type { EngineConnection, EngineRun, EngineSchedule, EngineTrigger } from '@/lib/engine/types'
import { isSetupPending } from '@/lib/engine/setup-pending'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { refusal, refusalOf, type ActionRefusal, type SuccessResult } from '@/lib/i18n/action-error'
import { nextRunAt } from '@/lib/schedules/cron'
import { latestOutcomes, type TaskOutcome } from '@/lib/schedules/outcomes'
import { selectMany } from '@/supabase/supabase-helpers'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'

// --- Scheduled tasks tab (cron / one-shot) ---
// rerun-engine exposes schedule CRUD under /agents/:id/schedules. Per-fire run
// history is read via the /runs endpoints (see listRunsAction of agent.actions.ts /
// listScheduleRunsAction below).

export type WorkspaceRoutine = Pick<EngineSchedule, 'slug' | 'name' | 'cron' | 'runAt' | 'timezone' | 'everyWeeks' | 'weeksFrom' | 'enabled' | 'lastRunAt' | 'kind'> & {
    // The linked computer a script routine runs on, null on the workspace machine or for an instruction.
    runsOn: string | null
    agentId: string
    nextRunAt: string | null
    runningSince: string | null
    // The coworker's install is still running: its routines stay off until it finishes, and turning
    // one on would start a second install beside it.
    setupPending: boolean
}

export type WorkspaceRoutines = { routines: WorkspaceRoutine[]; canRename: boolean }

// The engine only lists schedules per agent, so this fans out over the workspace's agents on its one
// machine, the ones the caller can see. An agent whose box call fails drops out rather than emptying
// the whole list.
export async function listWorkspaceRoutinesAction(): Promise<WorkspaceRoutines> {
    const actor = await requireLightSessionActor()
    const workspaceId = actor.workspaceId
    const [{ data: agents }, visible] = await Promise.all([selectMany(createServiceRoleClient(), 'agents', ['id', 'engine_agent_id', 'disabled_at'] as const, { workspace_id: workspaceId, kind: 'coworker' }), visibleAgentIds(actor)])
    const runnable = keepVisible(agents ?? [], visible, agent => agent.id).filter(agent => agent.engine_agent_id && !agent.disabled_at)
    // A workspace with no coworker and no machine has no routine to list, and nothing to fail on.
    const conn = await getWorkspaceConnection(workspaceId).catch(err => {
        if (runnable.length === 0) return null
        throw err
    })
    if (!conn) return { routines: [], canRename: false }
    // The Chief of Staff's own routines sit with the coworkers', for a person at the screen, where there is one.
    const owners = runnable.map(agent => ({ id: agent.id, engineAgentId: agent.engine_agent_id as string }))
    if (actor.kind === 'user' && (await supportsForemanCoworker(conn)) && (await workspaceHasChiefOfStaff(workspaceId))) owners.push({ id: FOREMAN_AGENT_ID, engineAgentId: FOREMAN_AGENT_ID })
    if (owners.length === 0) return { routines: [], canRename: false }

    const now = new Date()
    const canRename = supportsScheduleRename(conn)
    const perAgent = await Promise.allSettled(owners.map(owner => routinesOf(conn, owner.id, owner.engineAgentId, now)))

    return { routines: perAgent.flatMap(result => (result.status === 'fulfilled' ? result.value : [])).sort(byNextRun), canRename: await canRename }
}

// One coworker's routines, read the way the workspace's list reads them. Null when they could not be
// read, which is not a coworker without any: the list on screen stays.
export async function listAgentRoutinesAction(agentId: string): Promise<WorkspaceRoutines | null> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [routines, canRename] = await Promise.all([routinesOf(conn, agentId, engineAgentId, new Date()), supportsScheduleRename(conn)])
        return { routines: routines.sort(byNextRun), canRename }
    } catch {
        return null
    }
}

async function routinesOf(conn: EngineConnection, agentId: string, engineAgentId: string, now: Date): Promise<WorkspaceRoutine[]> {
    const [schedules, runs, detail] = await Promise.all([
        engineListSchedules(conn, engineAgentId),
        engineListRuns(conn, engineAgentId, { status: 'running', limit: 20 }).catch(() => []),
        engineGetAgent(conn, engineAgentId).catch(() => null),
    ])
    // A promise of the Chief of Staff runs as a check-in, under its routine's slug.
    const scheduledRuns = runs.filter(run => run.status === 'running' && (run.triggerSource === 'schedule' || run.triggerSource === 'checkin'))
    const setupPending = detail ? isSetupPending(detail) : false
    return schedules.map(schedule => ({
        agentId,
        slug: schedule.slug,
        name: schedule.name,
        cron: schedule.cron,
        runAt: schedule.runAt,
        timezone: schedule.timezone,
        everyWeeks: schedule.everyWeeks,
        weeksFrom: schedule.weeksFrom,
        enabled: schedule.enabled,
        lastRunAt: schedule.lastRunAt,
        kind: schedule.kind,
        runsOn: schedule.script?.runsOn ?? null,
        nextRunAt: nextRunAt(schedule, now),
        runningSince: scheduledRuns.find(run => run.triggerSlug === schedule.slug)?.startedAt ?? null,
        setupPending,
    }))
}

function byNextRun(a: WorkspaceRoutine, b: WorkspaceRoutine): number {
    if (a.nextRunAt === b.nextRunAt) return a.name.localeCompare(b.name)
    if (!a.nextRunAt) return 1
    if (!b.nextRunAt) return -1
    return a.nextRunAt.localeCompare(b.nextRunAt)
}

export async function getScheduleAction(agentId: string, slug: string): Promise<{ schedule: EngineSchedule; canRename: boolean } | null> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [schedule, canRename] = await Promise.all([engineGetSchedule(conn, engineAgentId, slug), supportsScheduleRename(conn)])
        return { schedule, canRename }
    } catch {
        return null
    }
}

// An engine older than script routines would keep the command as an instruction for the model.
export async function supportsScriptRoutinesAction(agentId: string): Promise<boolean> {
    try {
        const { conn } = await resolveAgentTarget(agentId)
        return await supportsScriptRoutines(conn)
    } catch {
        return false
    }
}

async function followAsCaller(agentId: string): Promise<void> {
    const { user, workspace, membership } = await getServerSession()
    if (user && workspace) await followCoworker(participantIdOf({ userId: user.id, organizationStaff: membership?.organization_staff }), workspace.id, agentId)
}

// An engine that predates routines every N weeks would drop the cadence and run the routine every week.
function namesEveryWeeks(params: { everyWeeks?: number | null }): boolean {
    return (params.everyWeeks ?? 1) > 1
}

export async function createScheduleAction(agentId: string, input: ScheduleCreateParams & SmartRoutingAsk): Promise<SuccessResult & { schedule?: EngineSchedule }> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        if (input.kind === 'script' && !(await supportsScriptRoutines(conn))) return { success: false, ...refusal('scriptRoutineNeedsUpdate') }
        if (namesEveryWeeks(input) && !(await supportsScheduleWeeks(conn))) return { success: false, ...refusal('everyWeeksRoutineNeedsUpdate') }
        const schedule = await engineCreateSchedule(conn, engineAgentId, await withAutomationRoute(conn, engineAgentId, input))
        await followAsCaller(agentId)
        return { success: true, schedule }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createScheduleFailed') }
    }
}

export async function updateScheduleAction(agentId: string, slug: string, input: ScheduleUpdateParams & SmartRoutingAsk): Promise<SuccessResult & { schedule?: EngineSchedule }> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        if (input.kind === 'script' && !(await supportsScriptRoutines(conn))) return { success: false, ...refusal('scriptRoutineNeedsUpdate') }
        if (namesEveryWeeks(input) && !(await supportsScheduleWeeks(conn))) return { success: false, ...refusal('everyWeeksRoutineNeedsUpdate') }
        const patch = await withAutomationRoute(conn, engineAgentId, input)
        const schedule = await engineUpdateSchedule(conn, engineAgentId, slug, patch)
        if (renameDropped(patch.name, schedule)) return { success: false, ...refusal('renameRoutineNeedsUpdate') }
        return { success: true, schedule }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateScheduleFailed') }
    }
}

export async function parseScheduleAction(input: string, ctx: { nowIso: string; timezone: string }): Promise<{ success: true; data: ParsedSchedule } | ({ success: false } & ActionRefusal)> {
    const workspaceId = await requireWorkspaceId()
    const trimmed = input.trim().slice(0, 500)
    if (!trimmed) return { success: false, ...refusal('describeSchedule') }
    const data = await parseSchedule(trimmed, ctx, await workspaceAiRegion(workspaceId))
    if (!data) return { success: false, ...refusal('scheduleNotUnderstood') }
    return { success: true, data }
}

export async function testScheduleAction(agentId: string, slug: string): Promise<SuccessResult & { runId?: string; sessionId?: string }> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.use')
        const { runId, sessionId } = await engineRunScheduleNow(conn, engineAgentId, slug)
        return { success: true, runId, sessionId }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'runScheduleFailed') }
    }
}

export async function deleteScheduleAction(agentId: string, slug: string): Promise<SuccessResult> {
    try {
        await requireFeatureContext('routines')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineDeleteSchedule(conn, engineAgentId, slug)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteScheduleFailed') }
    }
}

// --- Triggers tab (public webhook URLs) ---
// rerun-engine owns the trigger definitions under /agents/:id/triggers, exactly like schedules.
// Firing one is not here: that happens on the public /api/t/... route, with no session at all.

export async function listTriggersAction(agentId: string): Promise<EngineTrigger[]> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineListTriggers(conn, engineAgentId)
    } catch {
        return []
    }
}

const OUTCOME_RUNS = 100

// How each scheduled task and trigger of the coworker last ended, keyed by `outcomeKey`.
export async function listTaskOutcomesAction(agentId: string): Promise<Record<string, TaskOutcome>> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return latestOutcomes(await engineListRuns(conn, engineAgentId, { limit: OUTCOME_RUNS }))
    } catch {
        return {}
    }
}

export async function getTriggerAction(agentId: string, slug: string): Promise<EngineTrigger | null> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        return await engineGetTrigger(conn, engineAgentId, slug)
    } catch {
        return null
    }
}

// An engine that predates the JWT check refuses the whole write: the editor asks to update it instead.
async function refusesJwt(conn: EngineConnection, input: Pick<TriggerUpdateParams, 'verification'>): Promise<boolean> {
    return input.verification?.mode === 'jwt' && !(await supportsTriggerJwt(conn))
}

export async function createTriggerAction(agentId: string, input: TriggerCreateParams & SmartRoutingAsk): Promise<SuccessResult & { trigger?: EngineTrigger; engineTooOld?: true }> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        if (await refusesJwt(conn, input)) return { success: false, engineTooOld: true }
        const trigger = await engineCreateTrigger(conn, engineAgentId, await withAutomationRoute(conn, engineAgentId, input))
        await followAsCaller(agentId)
        return { success: true, trigger }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'createTriggerFailed') }
    }
}

export async function updateTriggerAction(agentId: string, slug: string, input: TriggerUpdateParams & SmartRoutingAsk): Promise<SuccessResult & { trigger?: EngineTrigger; engineTooOld?: true }> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        if (await refusesJwt(conn, input)) return { success: false, engineTooOld: true }
        const trigger = await engineUpdateTrigger(conn, engineAgentId, slug, await withAutomationRoute(conn, engineAgentId, input))
        return { success: true, trigger }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateTriggerFailed') }
    }
}

export async function rotateTriggerTokenAction(agentId: string, slug: string): Promise<SuccessResult & { trigger?: EngineTrigger }> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        const trigger = await engineRotateTriggerToken(conn, engineAgentId, slug)
        return { success: true, trigger }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'rotateTriggerSecretFailed') }
    }
}

export async function deleteTriggerAction(agentId: string, slug: string): Promise<SuccessResult> {
    try {
        await requireFeatureContext('triggers')
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit')
        await engineDeleteTrigger(conn, engineAgentId, slug)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'deleteTriggerFailed') }
    }
}

async function runsForSessionTitle(agentId: string, title: string): Promise<EngineRun[]> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const [runs, sessions] = await Promise.all([engineListRuns(conn, engineAgentId), engineListSessions(conn, engineAgentId)])
        const sessionIds = new Set(sessions.filter(s => s.title === title).map(s => s.id))
        return runs.filter(r => r.sessionId && sessionIds.has(r.sessionId)).sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''))
    } catch {
        return []
    }
}

export async function listScheduleRunsAction(agentId: string, slug: string): Promise<EngineRun[]> {
    return runsForSessionTitle(agentId, `schedule: ${slug}`)
}

// A script routine's runs have no conversation: they are read by their routine. An engine that does
// not filter by routine answers every run, so the filter is applied here too.
export async function listScriptRunsAction(agentId: string, slug: string): Promise<EngineRun[]> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const runs = await engineListRuns(conn, engineAgentId, { triggerSlug: slug, limit: SCRIPT_HISTORY_RUNS })
        return runs.filter(run => run.triggerSource === 'schedule' && run.triggerSlug === slug && !run.sessionId)
    } catch {
        return []
    }
}

const SCRIPT_HISTORY_RUNS = 50

// What a script printed, read one run at a time: the list never carries it.
export async function getScriptRunOutputAction(agentId: string, runId: string): Promise<string | null> {
    try {
        const { conn, engineAgentId } = await resolveAgentTarget(agentId)
        const run = await engineGetRun(conn, engineAgentId, runId)
        return run.sessionId ? null : (run.output ?? '')
    } catch {
        return null
    }
}

export async function listTriggerRunsAction(agentId: string, slug: string): Promise<EngineRun[]> {
    return runsForSessionTitle(agentId, `trigger: ${slug}`)
}
