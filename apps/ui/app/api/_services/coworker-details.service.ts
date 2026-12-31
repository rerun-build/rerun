import 'server-only'
import { actorFromContext, agentRowIdOf, assertAgentAccess, COWORKER_NOT_FOUND } from '@/app/api/_auth/access'
import { assertPermission, assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { addonSlugSchema, agentKindOfEngineId, agentKindPolicy } from '@rerun/contracts'
import { FOREMAN_NAME_MAX, sanitizeForemanName } from '@/lib/foreman/name'
import { saveForemanName } from '@/lib/foreman/profile'
import { ApiError } from '@/lib/api-error'
import { AppError, refusal } from '@/lib/i18n/action-error'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { EngineSchedule, EngineTrigger } from '@/lib/engine/types'
import { deleteAgent, renameAgent, setAgentLook } from '@/app/api/_services/agent.service'
import { deleteAgentTrigger, listAgentTriggers, readAgentTrigger, updateAgentTrigger } from '@/app/api/_services/agent-triggers.service'
import { adoptEngineSession } from '@/app/api/_services/conversation.service'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { patchNotificationPrefs, readNotificationPrefs } from '@/app/api/_services/notification-prefs.service'
import { agentDataBase, deleteSchedule, EngineRequestError, engineRefusal, getAgent, getSchedule, listFiles, listSchedules, listSkillSummaries, readDbTableRows, runScheduleNow, SPACE_DATA_BASE, supportsScheduleRename, supportsScheduleWeeks, updateSchedule } from '@/lib/engine/client'
import { isSetupPending } from '@/lib/engine/setup-pending'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { translatorFor } from '@/lib/i18n/server-translator'
import { coworkerRuleOf } from '@/lib/notifications/prefs'
import { routineFrequency } from '@/lib/schedules/cron'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { assertContextFeature, FeatureUnavailableError } from '@/lib/workspace/features.server'
import type { CoworkerFile, CoworkerFiles, CoworkerTable, CoworkerNotifications, CoworkerNotifyMode, RoutineDetail, RoutineKind, RoutineRun, RoutinesView, SkillSummariesView, UpdateCoworkerInput, UpdateRoutineInput, WorkspaceFeature } from '@rerun/contracts'

// Renaming and deleting reach a coworker the engine may not answer for (switched off, not set up),
// so they only check the caller's Box, without asking the engine.
export async function updateCoworker(ctx: WorkspaceContext, agentId: string, input: UpdateCoworkerInput): Promise<void> {
    const { agent } = await assertPermissionOnAgent(agentId, 'coworkers.edit', actorFromContext(ctx))
    // The Chief of Staff wears its orb, and its name is the one the workspace gave it.
    if (agentKindPolicy(agent.kind).look === 'orb') return renameForeman(ctx, input)
    if (input.name !== undefined) await renameAgent(agentId, input.name)
    if (input.look !== undefined) await setAgentLook(agentId, input.look)
}

async function renameForeman(ctx: WorkspaceContext, input: UpdateCoworkerInput): Promise<void> {
    if (input.look !== undefined) throw new AppError('updateCoworkerFailed')
    if (input.name === undefined) return
    const name = sanitizeForemanName(input.name)
    if (!name) throw new AppError('foremanNameInvalid', { max: FOREMAN_NAME_MAX })
    await saveForemanName(ctx, name)
}

export async function deleteCoworker(ctx: WorkspaceContext, agentId: string): Promise<void> {
    await assertPermissionOnAgent(agentId, 'coworkers.delete', actorFromContext(ctx))
    await deleteAgent(agentId)
}

type CronLabeler = (schedule: EngineSchedule) => string | null

// The words of the web's routine list: cronstrue alone declines neither the days nor the counts of every language.
async function cronLabeler(ctx: WorkspaceContext): Promise<CronLabeler> {
    const locale = await recipientLocale(ctx.supabase, ctx.userId, ctx.workspace.id)
    const t = await translatorFor(locale, 'agent')
    return schedule => (schedule.cron ? routineFrequency(schedule, t, locale) : null)
}

const scheduleView = (schedule: EngineSchedule, label: CronLabeler) => ({ kind: 'schedule' as const, slug: schedule.slug, name: schedule.name, enabled: schedule.enabled, cronLabel: label(schedule), runAt: schedule.runAt, timezone: schedule.timezone })
const triggerView = (trigger: EngineTrigger) => ({ kind: 'trigger' as const, slug: trigger.slug, name: trigger.name, enabled: trigger.enabled, cronLabel: null, runAt: null, timezone: null, addon: addonSlugSchema.safeParse(trigger.managedBy).data ?? null, messages: trigger.messages ? { names: trigger.messages.chats?.map(chat => chat.name) ?? null } : null })

// The phone shows scheduled tasks and triggers in one list, and an organization closes each on its own
// (Routines, Incoming webhooks), as on the web: the list keeps what is open, a closed kind is a 403.
const KIND_FEATURE = { schedule: 'routines', trigger: 'triggers' } as const satisfies Record<RoutineKind, WorkspaceFeature>

async function kindOpen(ctx: WorkspaceContext, kind: RoutineKind): Promise<boolean> {
    try {
        await assertContextFeature(ctx, KIND_FEATURE[kind])
        return true
    } catch (err) {
        if (err instanceof FeatureUnavailableError) return false
        throw err
    }
}

async function assertRoutineKindOpen(ctx: WorkspaceContext, kind: RoutineKind): Promise<void> {
    if (!(await kindOpen(ctx, kind))) throw new FeatureUnavailableError()
}

export async function listCoworkerRoutines(ctx: WorkspaceContext, agentId: string): Promise<RoutinesView> {
    const [schedulesOpen, triggersOpen] = await Promise.all([kindOpen(ctx, 'schedule'), kindOpen(ctx, 'trigger')])
    if (!schedulesOpen && !triggersOpen) throw new FeatureUnavailableError()
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actorFromContext(ctx))
    const [schedules, triggers] = await Promise.all([schedulesOpen ? listSchedules(conn, engineAgentId) : [], triggersOpen ? listAgentTriggers(agentId, actorFromContext(ctx)) : []])
    const label = await cronLabeler(ctx)
    return { routines: [...schedules.map(schedule => scheduleView(schedule, label)), ...triggers.map(triggerView)] }
}

// One routine as the phone edits it (RER-1297).
export async function getCoworkerRoutine(ctx: WorkspaceContext, agentId: string, kind: RoutineKind, slug: string): Promise<RoutineDetail> {
    await assertRoutineKindOpen(ctx, kind)
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actorFromContext(ctx))
    if (kind === 'trigger') {
        const trigger = await onRoutine(() => readAgentTrigger(agentId, slug, actorFromContext(ctx)))
        return { ...triggerView(trigger), cron: null, everyWeeks: null, weeksFrom: null, body: trigger.body, script: false, canRename: false }
    }
    const [schedule, canRename] = await Promise.all([onRoutine(() => getSchedule(conn, engineAgentId, slug)), supportsScheduleRename(conn)])
    return { ...scheduleView(schedule, await cronLabeler(ctx)), cron: schedule.cron, everyWeeks: schedule.everyWeeks ?? null, weeksFrom: schedule.weeksFrom ?? null, body: schedule.kind === 'script' ? '' : schedule.body, script: schedule.kind === 'script', canRename }
}

// A box that predates renaming drops the unknown field and still answers 200.
export function renameDropped(sent: string | undefined, saved: { name: string }): boolean {
    return sent !== undefined && saved.name !== sent.trim()
}

export async function updateCoworkerRoutine(ctx: WorkspaceContext, agentId: string, kind: RoutineKind, slug: string, { enabled, name, cron, runAt, everyWeeks, body }: UpdateRoutineInput): Promise<void> {
    await assertRoutineKindOpen(ctx, kind)
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actorFromContext(ctx))
    if (kind === 'trigger') {
        // A trigger's name is set where it is created: the engine renames none.
        if ([name, cron, runAt, everyWeeks].some(value => value !== undefined)) throw new ApiError(400, refusal('updateScheduleFailed'))
        await onRoutine(() => updateAgentTrigger(agentId, slug, { enabled, body }, actorFromContext(ctx)))
        return
    }
    if (body !== undefined) {
        const current = await onRoutine(() => getSchedule(conn, engineAgentId, slug))
        // A script's body is its command: the phone never rewrites it.
        if (current.kind === 'script') throw new ApiError(400, refusal('updateScheduleFailed'))
    }
    // An engine that predates routines every N weeks would drop the cadence and run it every week.
    if ((everyWeeks ?? 1) > 1 && !(await supportsScheduleWeeks(conn))) throw new ApiError(409, refusal('everyWeeksRoutineNeedsUpdate'))
    const schedule = await onRoutine(() => updateSchedule(conn, engineAgentId, slug, { enabled, name, body, cron, runAt, everyWeeks }))
    if (renameDropped(name, schedule)) throw new ApiError(409, refusal('renameRoutineNeedsUpdate'))
}

export async function deleteCoworkerRoutine(ctx: WorkspaceContext, agentId: string, kind: RoutineKind, slug: string): Promise<void> {
    await assertRoutineKindOpen(ctx, kind)
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actorFromContext(ctx))
    await onRoutine(() => (kind === 'schedule' ? deleteSchedule(conn, engineAgentId, slug) : deleteAgentTrigger(agentId, slug, actorFromContext(ctx))))
}

export async function listCoworkerSkills(ctx: WorkspaceContext, agentId: string): Promise<SkillSummariesView> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actorFromContext(ctx))
    return { skills: await listSkillSummaries(conn, engineAgentId) }
}

const missingRoutine = (err: unknown): never => {
    if (err instanceof EngineRequestError && err.status === 404) throw new ApiError(404, refusal('routineNotFound'))
    throw err
}

async function onRoutine<T>(call: () => Promise<T>): Promise<T> {
    try {
        return await call()
    } catch (err) {
        return missingRoutine(err)
    }
}

// Runs a scheduled task at once, paused or not, the way the web's "Run now" does: using a coworker is
// enough. Its run is a conversation of the hub, opened like any other.
export async function runCoworkerRoutine(ctx: WorkspaceContext, agentId: string, slug: string): Promise<RoutineRun> {
    const actor = actorFromContext(ctx)
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.use', actor)
    const [schedule, detail] = await Promise.all([getSchedule(conn, engineAgentId, slug).catch(missingRoutine), getAgent(conn, engineAgentId).catch(() => null)])
    if (!schedule.enabled && detail && isSetupPending(detail)) throw new ApiError(409, refusal('routineSetupPending'))
    const { runId, sessionId } = await runScheduleNow(conn, engineAgentId, slug)
    // A script answers an empty session: it writes in no conversation.
    if (!sessionId) return { runId, sessionId: null }
    const rowId = await agentRowIdOf(agentId, ctx.workspace.id)
    if (agentKindPolicy(agentKindOfEngineId(engineAgentId)).conversations === 'shared') return { runId, sessionId: await adoptEngineSession(rowId, sessionId, schedule.name, actor) }
    return { runId, sessionId: await ownThreadOf(rowId, sessionId, ctx.userId) }
}

// The engine's webhook already gave the run's thread to the member who reads the routines, and a
// check-in opens its own only once it speaks: the caller opens the thread only when it is theirs.
async function ownThreadOf(agentRowId: string, engineSessionId: string, userId: string): Promise<string | null> {
    const { data } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['id', 'owner_user_id'] as const, { agent_id: agentRowId, engine_session_id: engineSessionId })
    return data?.owner_user_id === userId ? data.id : null
}

export async function readCoworkerNotifications(ctx: WorkspaceContext, agentId: string): Promise<CoworkerNotifications> {
    await assertAgentAccess(agentId, 'use', actorFromContext(ctx))
    return { mode: coworkerRuleOf(await readNotificationPrefs(ctx.userId, ctx.workspace.id), agentId).mode }
}

// Only the mode moves: whether the caller follows the coworker's scheduled tasks is kept as it was.
export async function setCoworkerNotifications(ctx: WorkspaceContext, agentId: string, mode: CoworkerNotifyMode): Promise<void> {
    await assertAgentAccess(agentId, 'use', actorFromContext(ctx))
    const rule = coworkerRuleOf(await readNotificationPrefs(ctx.userId, ctx.workspace.id), agentId)
    await patchNotificationPrefs(ctx.userId, ctx.workspace.id, { coworkers: { [agentId]: { ...rule, mode } } })
}

// The engine lists one folder at a time, so the walk is bounded: a coworker that cloned a repository
// must not turn opening its details into hundreds of calls to its Box.
const FILE_WALK = { maxListings: 40, maxDepth: 5, maxFiles: 300 }
const MEDIA_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'heif', 'avif'])
const SKIPPED_DIRS = new Set(['node_modules'])

const kindOf = (name: string): CoworkerFile['kind'] => (MEDIA_EXTENSIONS.has(name.split('.').pop()?.toLowerCase() ?? '') ? 'media' : 'doc')
const isHidden = (name: string) => name.startsWith('.')

export async function listCoworkerFiles(ctx: WorkspaceContext, agentId: string): Promise<CoworkerFiles> {
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'computers.use', actorFromContext(ctx))
    const base = `/agents/${engineAgentId}/files`
    const files: CoworkerFile[] = []
    let level = ['']
    let listings = 0
    let truncated = false

    for (let depth = 0; level.length > 0; depth++) {
        const budget = FILE_WALK.maxListings - listings
        if (depth >= FILE_WALK.maxDepth || budget <= 0) {
            truncated = true
            break
        }
        if (level.length > budget) truncated = true
        const folders = level.slice(0, budget)
        listings += folders.length
        const listed = await Promise.all(folders.map(async folder => ({ folder, entries: await listFiles(conn, base, folder || '.') })))

        const next: string[] = []
        for (const { folder, entries } of listed) {
            for (const entry of entries) {
                if (isHidden(entry.name)) continue
                const path = folder ? `${folder}/${entry.name}` : entry.name
                if (entry.type === 'dir') {
                    if (!SKIPPED_DIRS.has(entry.name)) next.push(path)
                    continue
                }
                files.push({ path, name: entry.name, size: entry.size, modifiedAt: entry.modifiedAt ?? null, kind: kindOf(entry.name) })
            }
        }
        level = next
    }

    files.sort((a, b) => (b.modifiedAt ?? '').localeCompare(a.modifiedAt ?? ''))
    if (files.length > FILE_WALK.maxFiles) truncated = true
    return { files: files.slice(0, FILE_WALK.maxFiles), truncated }
}

const TABLE_ROWS_READ = 50

// The first rows of one of its tables, or of the Box database, for the sheet the app opens from a chat.
export async function readCoworkerTable(ctx: WorkspaceContext, agentId: string, table: string, scope: CoworkerTable['scope']): Promise<CoworkerTable> {
    const actor = actorFromContext(ctx)
    const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
    if (scope === 'shared') await assertPermission(actor, 'brain.read')
    const base = scope === 'shared' ? SPACE_DATA_BASE : agentDataBase(engineAgentId)
    try {
        const { columns, rows, total } = await readDbTableRows(conn, base, table, { limit: TABLE_ROWS_READ, offset: 0 })
        // Each row also carries the `__rowid` the web browser edits by, which the app has no use for.
        return { table, scope, columns, rows: rows.map(row => Object.fromEntries(columns.map(column => [column, row[column]]))), total }
    } catch (err) {
        // The engine refuses a table it does not have with a 400; its 404 means it does not know the coworker.
        if (err instanceof EngineRequestError && err.status === 400 && engineRefusal(err)?.startsWith('Table not found')) throw new ApiError(404, refusal('tableNotFound'))
        if (err instanceof EngineRequestError && err.status === 404) throw new AuthorizationError(COWORKER_NOT_FOUND)
        throw err
    }
}
