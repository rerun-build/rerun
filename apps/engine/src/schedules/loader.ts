import { readFile, readdir, mkdir, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import matter from 'gray-matter'
import { engineSlug, asAutomationRoute, asReasoningEffort, keptAutomationRoute, everyWeeksOf, isValidWeeksFrom, providerSchema, routineTaskSchema, scheduleScriptSchema, TASK_ROUTINE_COMMAND, type AutomationRoute, type MessageAuthor, type Provider, type ReasoningEffort, type ScheduleKind, type ScheduleScript } from '@rerun/contracts'
import { parseFrontmatter } from '../lib/frontmatter.js'
import { firstWeekOf } from './cron.js'
import { scheduleFile, schedulesDir } from '../config/paths.js'
import { writeFileAtomic } from '../lib/atomic-write.js'
import { nowIso } from '../lib/ids.js'
import { withKeyedLock } from '../lib/lock.js'
import { logger } from '../lib/logger.js'
import { authorMetadata, sendNotification } from '../runtime/notify.js'

export type Schedule = {
    slug: string
    name: string
    description: string
    enabled: boolean
    cron: string | null
    runAt: string | null
    timezone: string | null
    // The cron runs one week out of `everyWeeks`, from the week of `weeksFrom` (YYYY-MM-DD in the
    // routine's zone). Both null: every week.
    everyWeeks: number | null
    weeksFrom: string | null
    lastRunAt: string | null
    // Where the next run of a cron is counted from when that is not its last run: when it was given a new
    // time, switched back on or let go of an occurrence. Cleared by the next run.
    countsFrom: string | null
    connectionId: string | null
    provider: Provider | null
    model: string | null
    // How long the model thinks on this routine's runs; null follows the agent.
    effort: ReasoningEffort | null
    // The route Smart routing gave it when it was saved; null when it is not on Smart routing.
    smartRoute: AutomationRoute | null
    // A routine the Chief of Staff set itself to come back to something: it fires as a check-in,
    // which reads and speaks only when there is something to say.
    checkIn: boolean
    // A script runs `body` as a shell command, with no model: see `script-run.ts`.
    kind: ScheduleKind
    script: ScheduleScript | null
    // The chat it was created from, to carry on there (RER-1186); null runs in a thread of its own.
    conversationId: string | null
    body: string
    createdAt: string
}

export type ScheduleInput = {
    name: string
    description?: string
    body: string
    cron?: string | null
    runAt?: string | null
    timezone?: string | null
    everyWeeks?: number | null
    weeksFrom?: string | null
    enabled?: boolean
    connectionId?: string | null
    provider?: Provider | null
    model?: string | null
    effort?: ReasoningEffort | null
    smartRoute?: AutomationRoute | null
    checkIn?: boolean
    kind?: ScheduleKind
    script?: ScheduleScript | null
    conversationId?: string | null
}

const PROVIDERS: Provider[] = providerSchema.options

function str(value: unknown): string | null {
    return typeof value === 'string' && value.length > 0 ? value : null
}

// YAML reads an unquoted `2026-12-14` as a Date at UTC midnight, so a file edited by hand keeps its date.
function weeksFromOf(value: unknown): string | null {
    const text = value instanceof Date ? (Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10)) : str(value)
    return text && isValidWeeksFrom(text) ? text : null
}

function toProvider(value: unknown): Provider | null {
    return typeof value === 'string' && (PROVIDERS as string[]).includes(value) ? (value as Provider) : null
}

// Field by field: one value the engine no longer offers falls back on its own, and never sends a
// script meant for a linked computer to the workspace machine.
function toScript(data: Record<string, unknown>): ScheduleScript {
    const { shape } = scheduleScriptSchema
    const field = <K extends keyof typeof shape>(key: K, value: unknown) => {
        const parsed = shape[key].safeParse(value ?? undefined)
        return (parsed.success ? parsed.data : shape[key].parse(undefined)) as ScheduleScript[K]
    }
    const task = routineTaskSchema.safeParse(data.task)
    return { runsOn: field('runsOn', str(data.runsOn)), folder: field('folder', data.folder), timeoutSec: field('timeoutSec', data.timeoutSec), notify: field('notify', data.notify), ...(task.success ? { task: task.data } : {}) }
}

// A script runs no model and is never a check-in: whatever an older file or a caller says about those
// is dropped, and an instruction keeps no script settings.
function normalized(schedule: Schedule): Schedule {
    const timed = withCronFields(schedule)
    if (timed.kind !== 'script') return { ...timed, script: null }
    const script = timed.script ?? scheduleScriptSchema.parse({})
    return { ...timed, script, body: script.task ? TASK_ROUTINE_COMMAND : timed.body, connectionId: null, provider: null, model: null, effort: null, smartRoute: null, checkIn: false, conversationId: null }
}

// What belongs to a cron: a one-off keeps none of it, and an interval of one week is no cadence.
function withCronFields(schedule: Schedule): Schedule {
    const everyWeeks = schedule.cron ? everyWeeksOf(schedule.everyWeeks) : null
    return { ...schedule, everyWeeks, weeksFrom: everyWeeks ? schedule.weeksFrom : null, countsFrom: schedule.cron ? schedule.countsFrom : null }
}

// A routine is either recurring or a one-off: the mode the caller gives clears the other. A one-off given
// a date after its last run is a new occurrence, due again (RER-1654), and switched back on unless the
// caller says otherwise, its run having switched it off; one given a date it already ran past stays done.
// The runs of a cron are not the one-off's. A one-off made recurring counts from now: from its date or
// its run, a slot already passed would fire within a tick.
function retimed(schedule: Schedule, timing: { cron?: string | null; runAt?: string | null; enabled?: boolean }): Schedule {
    if (timing.runAt) {
        const oneOffRanAt = schedule.cron ? null : schedule.lastRunAt
        if (oneOffRanAt && new Date(oneOffRanAt).getTime() >= new Date(timing.runAt).getTime()) return schedule
        return { ...schedule, cron: null, lastRunAt: null, enabled: oneOffRanAt ? (timing.enabled ?? true) : schedule.enabled }
    }
    if (timing.cron) return { ...schedule, runAt: null, countsFrom: schedule.runAt ? nowIso() : schedule.countsFrom }
    return schedule
}

// The first week is the caller's, or the one the routine had for the same cadence, or else the week of
// the cron's next run: created on a Wednesday, "every other Monday" starts next Monday.
function anchored(schedule: Schedule, previous: Schedule | null, givenWeeksFrom: string | null | undefined): Schedule {
    if (!schedule.everyWeeks) return schedule
    const kept = previous?.everyWeeks === schedule.everyWeeks ? previous.weeksFrom : null
    const weeksFrom = givenWeeksFrom || kept || firstWeekOf(schedule, new Date())
    return { ...schedule, weeksFrom }
}

const TIMING = ['cron', 'timezone', 'everyWeeks', 'weeksFrom'] as const

// A recurring routine switched back on, or given a new time, counts from now: from its last run under
// the old timing, a slot of the new one already passed would fire within a tick (RER-1819), and from the
// run before it was switched off, a missed day of the old system included.
function countedFromNow(previous: Schedule | null, next: Schedule): Schedule {
    if (!previous || !next.enabled || !next.cron || next.runAt) return next
    const timingChanged = TIMING.some(key => previous[key] !== next[key])
    return !previous.enabled || timingChanged ? { ...next, countsFrom: nowIso() } : next
}

function toSchedule(slug: string, raw: string): Schedule {
    const { data, body } = parseFrontmatter(raw)
    const kind: ScheduleKind = data.kind === 'script' ? 'script' : 'instruction'
    // A cadence with no first week to count from runs every week, and is read as such.
    const weeksFrom = weeksFromOf(data.weeksFrom)
    return normalized({
        slug,
        name: typeof data.name === 'string' ? data.name : slug,
        description: typeof data.description === 'string' ? data.description : '',
        enabled: data.enabled !== false,
        cron: str(data.cron),
        runAt: str(data.runAt),
        timezone: str(data.timezone),
        everyWeeks: weeksFrom ? everyWeeksOf(data.everyWeeks) : null,
        weeksFrom,
        lastRunAt: str(data.lastRunAt),
        countsFrom: str(data.countsFrom),
        connectionId: str(data.connection),
        provider: toProvider(data.provider),
        model: str(data.model),
        effort: asReasoningEffort(data.effort),
        smartRoute: asAutomationRoute(data.smartRoute),
        checkIn: data.checkIn === true,
        kind,
        script: kind === 'script' ? toScript(data) : null,
        conversationId: str(data.conversation),
        body: body.trim(),
        createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
    })
}

function serialize(schedule: Schedule): string {
    return matter.stringify(`\n${schedule.body.trim()}\n`, {
        name: schedule.name,
        description: schedule.description,
        enabled: schedule.enabled,
        cron: schedule.cron,
        runAt: schedule.runAt,
        timezone: schedule.timezone,
        // Written only when set, so a routine of every week keeps the file it had.
        ...(schedule.everyWeeks ? { everyWeeks: schedule.everyWeeks, weeksFrom: schedule.weeksFrom } : {}),
        lastRunAt: schedule.lastRunAt,
        ...(schedule.countsFrom ? { countsFrom: schedule.countsFrom } : {}),
        connection: schedule.connectionId,
        provider: schedule.provider,
        model: schedule.model,
        // Written only when set, so every other routine keeps the file it had.
        ...(schedule.effort ? { effort: schedule.effort } : {}),
        ...(schedule.smartRoute ? { smartRoute: schedule.smartRoute } : {}),
        ...(schedule.checkIn ? { checkIn: true } : {}),
        ...(schedule.conversationId ? { conversation: schedule.conversationId } : {}),
        ...(schedule.kind === 'script' && schedule.script
            ? { kind: 'script', runsOn: schedule.script.runsOn, folder: schedule.script.folder, timeoutSec: schedule.script.timeoutSec, notify: schedule.script.notify, ...(schedule.script.task ? { task: schedule.script.task } : {}) }
            : {}),
        createdAt: schedule.createdAt,
    })
}

// How a list tells it from an instruction, the kind most routines are.
export const routineKindText = ({ kind, script }: Pick<Schedule, 'kind' | 'script'>): string => (script?.task ? `shown task ${script.task.slug}, ` : kind === 'script' ? 'script, ' : '')

// What an export carries of a routine that runs a shown task: not the values its owner gives it, which the copy
// asks for again. Null for any other routine, which travels as it is.
export function scheduleForArchive(schedule: Schedule): string | null {
    const { script } = schedule
    return script?.task ? serialize({ ...schedule, script: { ...script, task: { ...script.task, values: {} } } }) : null
}

export function scheduleExists(agentId: string, slug: string): boolean {
    return existsSync(scheduleFile(agentId, slug))
}

export async function listSchedules(agentId: string): Promise<Schedule[]> {
    const root = schedulesDir(agentId)
    if (!existsSync(root)) return []
    const entries = await readdir(root, { withFileTypes: true })
    const schedules: Schedule[] = []
    for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const slug = entry.name.slice(0, -3)
        // A one-off deletes itself once its run is done, possibly between the readdir and this read.
        const raw = await readFile(scheduleFile(agentId, slug), 'utf8').catch((err: NodeJS.ErrnoException) => {
            if (err.code === 'ENOENT') return null
            throw err
        })
        if (raw !== null) schedules.push(toSchedule(slug, raw))
    }
    return schedules
}

// For a folder the scheduler cannot see yet (an import still in staging): once it lands among the agents,
// a routine already on would be due at the next tick, before anything else could switch it off. Read as
// the scheduler reads it: a routine with no clock never fires and is left as it is.
export async function switchOffSchedulesIn(agentFolder: string): Promise<void> {
    const root = resolve(agentFolder, 'schedules')
    if (!existsSync(root)) return
    for (const entry of await readdir(root, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith('.md')) continue
        const path = resolve(root, entry.name)
        const schedule = toSchedule(entry.name.slice(0, -3), await readFile(path, 'utf8'))
        if (schedule.enabled && (schedule.cron || schedule.runAt)) await writeFileAtomic(path, serialize({ ...schedule, enabled: false }))
    }
}

export async function readSchedule(agentId: string, slug: string): Promise<Schedule> {
    return toSchedule(slug, await readFile(scheduleFile(agentId, slug), 'utf8'))
}

// Every read-modify-write of one schedule file goes through here, so the scheduler marking it fired
// and the agent editing it can never read the file while the other is rewriting it.
function withScheduleLock<T>(agentId: string, slug: string, fn: () => Promise<T>): Promise<T> {
    return withKeyedLock(`schedule:${agentId}:${slug}`, fn)
}

// A file with no front matter was not written by `serialize`: re-serializing it would turn it into
// an enabled schedule with no cron and no body.
async function readScheduleForUpdate(agentId: string, slug: string): Promise<Schedule> {
    const raw = await readFile(scheduleFile(agentId, slug), 'utf8')
    if (!matter.test(raw)) throw new Error(`schedule ${slug} has no front matter, refusing to rewrite it`)
    return toSchedule(slug, raw)
}

// Told after a routine was edited, switched on or off, or deleted (`next` null), whoever did it: the API,
// the app or the coworker's own tools. The scheduler stops or starts again a script with no limit.
type ScheduleChange = (agentId: string, slug: string, previous: Schedule | null, next: Schedule | null) => void
let onChange: ScheduleChange = () => {}

export function onScheduleChange(listener: ScheduleChange): void {
    onChange = listener
}

export async function writeSchedule(agentId: string, input: ScheduleInput, author?: MessageAuthor): Promise<Schedule> {
    const slug = engineSlug(input.name)
    const { schedule, previous } = await withScheduleLock(agentId, slug, async () => {
        const existing = scheduleExists(agentId, slug) ? await readScheduleForUpdate(agentId, slug) : null
        const draft: Schedule = normalized(retimed({
            slug,
            name: input.name,
            description: input.description ?? existing?.description ?? '',
            enabled: input.enabled ?? existing?.enabled ?? true,
            cron: input.cron ?? existing?.cron ?? null,
            runAt: input.runAt ?? existing?.runAt ?? null,
            timezone: input.timezone ?? existing?.timezone ?? null,
            // null or 1 is the caller going back to every week.
            everyWeeks: input.everyWeeks !== undefined ? input.everyWeeks : (existing?.everyWeeks ?? null),
            // `anchored` sets it below, from the caller, the routine or the next run.
            weeksFrom: null,
            lastRunAt: existing?.lastRunAt ?? null,
            countsFrom: existing?.countsFrom ?? null,
            // `!== undefined` rather than `??`: null is a value here, the one that says "follow the
            // agent", and coalescing would silently keep the pair the caller just cleared.
            connectionId: input.connectionId !== undefined ? input.connectionId : (existing?.connectionId ?? null),
            provider: input.provider !== undefined ? input.provider : (existing?.provider ?? null),
            model: input.model !== undefined ? input.model : (existing?.model ?? null),
            effort: input.effort !== undefined ? input.effort : (existing?.effort ?? null),
            smartRoute: keptAutomationRoute(input, existing),
            checkIn: input.checkIn ?? existing?.checkIn ?? false,
            kind: input.kind ?? existing?.kind ?? 'instruction',
            script: input.script !== undefined ? input.script : (existing?.script ?? null),
            conversationId: input.conversationId !== undefined ? input.conversationId : (existing?.conversationId ?? null),
            body: input.body,
            createdAt: existing?.createdAt || nowIso(),
        }, input))
        const next = countedFromNow(existing, anchored(draft, existing, input.weeksFrom))
        await mkdir(schedulesDir(agentId), { recursive: true })
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(next))
        return { schedule: next, previous: existing }
    })
    onChange(agentId, slug, previous, schedule)
    // Every author lands here (the API, the Foreman, the agent's own tool), so this is the one place
    // that can tell the hub a first schedule exists. Fire and forget, like every notification.
    // `authorId` is the member whose chat message led the agent to create it, when there was one.
    if (!previous) void sendNotification({ event: 'agent.schedule.created', kind: 'info', agentId, message: schedule.name, metadata: { scheduleSlug: slug, ...authorMetadata(author) } })
    return schedule
}

export type SchedulePatch = Partial<Pick<Schedule, 'name' | 'description' | 'body' | 'cron' | 'runAt' | 'timezone' | 'everyWeeks' | 'weeksFrom' | 'enabled' | 'connectionId' | 'provider' | 'model' | 'effort' | 'smartRoute' | 'kind' | 'script'>>

// Edits the file at its own slug. `name` is only the label: the slug, and with it the file, the run
// history and the hub's references, stay what they were when the schedule was created.
export async function updateScheduleAt(agentId: string, slug: string, patch: SchedulePatch): Promise<Schedule> {
    const { previous, next } = await withScheduleLock(agentId, slug, async () => {
        const current = await readScheduleForUpdate(agentId, slug)
        const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as SchedulePatch
        const next = countedFromNow(current, anchored(normalized(retimed({ ...current, ...defined, smartRoute: keptAutomationRoute(patch, current) }, patch)), current, patch.weeksFrom))
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(next))
        return { previous: current, next }
    })
    onChange(agentId, slug, previous, next)
    return next
}

export async function rewriteScheduleText(agentId: string, slug: string, rewrite: (text: string) => string): Promise<boolean> {
    if (!scheduleExists(agentId, slug)) return false
    return withScheduleLock(agentId, slug, async () => {
        const current = await readScheduleForUpdate(agentId, slug)
        const next: Schedule = { ...current, body: rewrite(current.body), description: rewrite(current.description) }
        if (next.body === current.body && next.description === current.description) return false
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(next))
        return true
    })
}

export async function deleteSchedule(agentId: string, slug: string): Promise<void> {
    const previous = scheduleExists(agentId, slug)
        ? await readSchedule(agentId, slug).catch(err => {
              logger.warn({ agent: agentId, schedule: slug, err }, 'schedule unreadable when deleted: a script with no limit it started is not stopped')
              return null
          })
        : null
    await rm(scheduleFile(agentId, slug), { force: true })
    onChange(agentId, slug, previous, null)
}

export async function markFired(agentId: string, slug: string, firedAt: string): Promise<void> {
    if (!scheduleExists(agentId, slug)) return
    await withScheduleLock(agentId, slug, async () => {
        const schedule = await readScheduleForUpdate(agentId, slug)
        schedule.lastRunAt = firedAt
        schedule.countsFrom = null
        if (schedule.runAt) schedule.enabled = false
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(schedule))
    })
}

// Lets go of what a routine was due for without running it: a cron waits for its next time after `at`, its
// last run untouched, and a one-off is done, which `lastRunAt` is what says. A copy never ran:
// `forgetLastRun` drops the run its source had.
export async function skipOccurrence(agentId: string, slug: string, at: string, opts?: { forgetLastRun?: boolean }): Promise<void> {
    if (!scheduleExists(agentId, slug)) return
    await withScheduleLock(agentId, slug, async () => {
        const schedule = await readScheduleForUpdate(agentId, slug)
        const lastRunAt = opts?.forgetLastRun ? null : schedule.lastRunAt
        const skipped: Schedule = schedule.runAt ? { ...schedule, enabled: false, lastRunAt: at } : { ...schedule, lastRunAt, countsFrom: at }
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(skipped))
    })
}

// Only the file the scheduler stamped at `firedAt` goes, still as it was fired: an edit made while the
// run was going (a new date, a new body, a cron, switched back on) is the user's newer intent and
// keeps the schedule.
export async function deleteFiredOneOff(agentId: string, fired: Schedule, firedAt: string): Promise<boolean> {
    const { slug } = fired
    if (!scheduleExists(agentId, slug)) return false
    return withScheduleLock(agentId, slug, async () => {
        const current = await readScheduleForUpdate(agentId, slug)
        if (!current.runAt || current.cron || current.enabled || current.lastRunAt !== firedAt) return false
        if (current.runAt !== fired.runAt || current.body !== fired.body || !isDeepStrictEqual(current.script?.task, fired.script?.task)) return false
        await rm(scheduleFile(agentId, slug), { force: true })
        return true
    })
}

// Back to "runs whatever the agent runs". Written at the schedule's own slug for the same reason
// as `updateScheduleAt`.
export async function clearScheduleModel(agentId: string, slug: string): Promise<void> {
    if (!scheduleExists(agentId, slug)) return
    await withScheduleLock(agentId, slug, async () => {
        const schedule = await readScheduleForUpdate(agentId, slug)
        schedule.connectionId = null
        schedule.provider = null
        schedule.model = null
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(schedule))
    })
}

// Written at the schedule's own slug for the same reason as `updateScheduleAt`: `writeSchedule`
// re-derives the slug from the name, so a renamed schedule would land in a second file and the
// original would stay behind, still enabled.
export async function setScheduleEnabled(agentId: string, slug: string, enabled: boolean, baselineAt?: string): Promise<void> {
    if (!scheduleExists(agentId, slug)) return
    const { previous, next } = await withScheduleLock(agentId, slug, async () => {
        const current = await readScheduleForUpdate(agentId, slug)
        const changed: Schedule = { ...current, enabled, countsFrom: baselineAt ?? current.countsFrom }
        await writeFileAtomic(scheduleFile(agentId, slug), serialize(changed))
        return { previous: current, next: changed }
    })
    onChange(agentId, slug, previous, next)
}
