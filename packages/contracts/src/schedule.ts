import { z } from 'zod'
import { providerSchema } from './agent.js'
import { automationRouteSchema } from './model-route.js'
import { reasoningEffortSchema } from './reasoning-effort.js'
import { namedValuesSchema, taughtValuesSchema, valuesByField } from './taught-task.js'

export const scheduleKindSchema = z.enum(['instruction', 'script'])
export type ScheduleKind = z.infer<typeof scheduleKindSchema>

export const SCRIPT_NO_LIMIT_SEC = 0
export const SCRIPT_SHORT_LIMIT_MAX_SEC = 3600
export const SCRIPT_TIMEOUT_CHOICES_SEC = [60, 300, 900, SCRIPT_SHORT_LIMIT_MAX_SEC, 21_600, 86_400, SCRIPT_NO_LIMIT_SEC] as const
// Only on the workspace machine, and only where its engine runs a script beside itself
// (`ENGINE_CAPABILITY_LONG_SCRIPTS`).
export const isLongScriptLimit = (timeoutSec: number): boolean => timeoutSec === SCRIPT_NO_LIMIT_SEC || timeoutSec > SCRIPT_SHORT_LIMIT_MAX_SEC
export const shortScriptLimit = (timeoutSec: number): number => (isLongScriptLimit(timeoutSec) ? SCRIPT_SHORT_LIMIT_MAX_SEC : timeoutSec)
export const SCRIPT_DEFAULT_TIMEOUT_SEC = 300
export const SCRIPT_DEFAULT_FOLDER = 'shared/'
// What a script exits with when it is stopped for running past its limit, as `timeout(1)` does.
export const SCRIPT_TIMEOUT_EXIT_CODE = 124

export const scriptNotifySchema = z.enum(['failures', 'always'])
export type ScriptNotify = z.infer<typeof scriptNotifySchema>

// A task a person showed the coworker, with the values the routine gives it every time.
export const routineTaskSchema = z.object({ slug: z.string().min(1).max(200), values: taughtValuesSchema.default({}) })
export type RoutineTask = z.infer<typeof routineTaskSchema>

// The command a routine keeps next to its `task`, for an engine that only knows commands: it fails and says why.
export const TASK_ROUTINE_COMMAND = 'echo "This routine runs a task shown on the screen, which this engine is too old for: update it." >&2; exit 1'

// A routine that runs a command as it is, with no model. `runsOn` is a linked computer's id, null for
// the workspace machine.
export const scheduleScriptSchema = z.object({
    runsOn: z.string().min(1).nullable().default(null),
    folder: z.string().max(500).default(SCRIPT_DEFAULT_FOLDER),
    timeoutSec: z
        .number()
        .int()
        .refine(value => (SCRIPT_TIMEOUT_CHOICES_SEC as readonly number[]).includes(value), 'unsupported timeout')
        .default(SCRIPT_DEFAULT_TIMEOUT_SEC),
    notify: scriptNotifySchema.default('failures'),
    // Runs this task in the coworker's browser instead of the command.
    task: routineTaskSchema.optional(),
})
export type ScheduleScript = z.infer<typeof scheduleScriptSchema>

export const scheduleSchema = z.object({
    slug: z.string(),
    name: z.string(),
    description: z.string().default(''),
    enabled: z.boolean().default(true),
    cron: z.string().nullable(),
    runAt: z.string().nullable(),
    timezone: z.string().nullable(),
    // An engine older than routines every N weeks sends neither: the cron runs every week.
    everyWeeks: z.number().int().nullish(),
    weeksFrom: z.string().nullish(),
    lastRunAt: z.string().nullable(),
    connectionId: z.string().nullable(),
    provider: providerSchema.nullable(),
    model: z.string().nullable(),
    // How long the model thinks on this routine's runs, brought down at run time to what the model it
    // ends up on takes. Null follows the coworker; an engine older than the field sends none.
    effort: reasoningEffortSchema.nullable().default(null),
    // Set on Smart routing; null otherwise, and on an engine older than the field.
    smartRoute: automationRouteSchema.nullable().default(null),
    // An engine older than script routines sends neither: every routine it has is an instruction.
    kind: scheduleKindSchema.default('instruction'),
    script: scheduleScriptSchema.nullable().default(null),
    body: z.string().default(''),
    // The engine session of the conversation the routine was created in and runs in (RER-1186); absent on
    // a routine with a thread of its own, and on an engine older than the field.
    conversationId: z.string().nullish(),
    createdAt: z.string(),
})
export type Schedule = z.infer<typeof scheduleSchema>

export const schedulesListSchema = z.object({ schedules: z.array(scheduleSchema) })

// A script as an agent or an API client describes it: a computer by its #handle, a limit in minutes.
export const SCRIPT_ON_WORKSPACE_MACHINE = 'workspace'
export const SCRIPT_TIMEOUT_CHOICES_MIN = SCRIPT_TIMEOUT_CHOICES_SEC.map(sec => sec / 60)

export const agentScriptInputSchema = z.object({
    runsOn: z.string().max(100).optional().describe(`The #handle of a linked computer to run it on, or '${SCRIPT_ON_WORKSPACE_MACHINE}' for the workspace machine (the default).`),
    folder: z.string().max(500).optional().describe("Where it starts. On the workspace machine: 'shared/…', the folder every coworker shares (the default), or 'workspace/…', the coworker's own. On a linked computer: a folder of that computer, its working folder when left out."),
    timeoutMinutes: z.number().int().optional().describe(`Stopped after this long and counted as failed (exit ${SCRIPT_TIMEOUT_EXIT_CODE}): ${SCRIPT_TIMEOUT_CHOICES_MIN.join(', ')}. Default ${SCRIPT_DEFAULT_TIMEOUT_SEC / 60}. Over 60 or 0 on the workspace machine only. 0 is no limit, for what must run day and night: it starts at its next time, starts again by itself after a crash or a restart of the machine, and never runs twice at once. Give it a frequent cron.`),
    notifyOnSuccess: z.boolean().optional().describe('Also notify the team when it succeeds. Left out, they hear only of a failure.'),
})
export type AgentScriptInput = z.infer<typeof agentScriptInputSchema>

// The computer the input names (a handle, a name or an id, for the engine to resolve), null for the
// workspace machine. Left out, the script stays where it ran.
export function scriptRunsOnRef(input: AgentScriptInput, current: ScheduleScript | null): string | null {
    const wanted = input.runsOn?.trim()
    if (!wanted) return current?.runsOn ?? null
    return wanted.toLowerCase() === SCRIPT_ON_WORKSPACE_MACHINE ? null : wanted
}

// `runsOn` is the computer's id once resolved, or the reference itself. What the input leaves out stays
// as it was; a folder only stays on the machine it belongs to.
export function scriptOfInput(input: AgentScriptInput, current: ScheduleScript | null, runsOn: string | null): ScheduleScript | { error: string } {
    const timeoutSec = input.timeoutMinutes === undefined ? (current?.timeoutSec ?? SCRIPT_DEFAULT_TIMEOUT_SEC) : input.timeoutMinutes * 60
    if (!(SCRIPT_TIMEOUT_CHOICES_SEC as readonly number[]).includes(timeoutSec)) return { error: `timeoutMinutes must be one of ${SCRIPT_TIMEOUT_CHOICES_MIN.join(', ')}` }
    const notify = input.notifyOnSuccess === undefined ? (current?.notify ?? 'failures') : input.notifyOnSuccess ? 'always' : 'failures'
    const folder = input.folder ?? (current && current.runsOn === runsOn ? current.folder : runsOn ? '' : SCRIPT_DEFAULT_FOLDER)
    return { runsOn, folder, timeoutSec, notify }
}

// A shown task runs in the browser the engine drives: it never outlives the engine.
const TASK_TIMEOUT_CHOICES_MIN = SCRIPT_TIMEOUT_CHOICES_SEC.filter(sec => !isLongScriptLimit(sec)).map(sec => sec / 60)

export const agentTaskInputSchema = agentScriptInputSchema.pick({ timeoutMinutes: true, notifyOnSuccess: true }).extend({
    timeoutMinutes: z.number().int().optional().describe(`Stopped after this long and counted as failed (exit ${SCRIPT_TIMEOUT_EXIT_CODE}): ${TASK_TIMEOUT_CHOICES_MIN.join(', ')}. Default ${SCRIPT_DEFAULT_TIMEOUT_SEC / 60}.`),
    slug: z.string().min(1).max(200).describe('The task, by its slug.'),
    values: namedValuesSchema.optional().describe('What to put at every run in each field that changes, a date in full with its year. Left out on an update, they stay as they were.'),
})
export type AgentTaskInput = z.infer<typeof agentTaskInputSchema>

export function scriptOfTaskInput({ slug, values, ...limits }: AgentTaskInput, current: ScheduleScript | null): ScheduleScript | { error: string } {
    const script = scriptOfInput(limits, current?.task ? current : null, null)
    if ('error' in script) return script
    if (isLongScriptLimit(script.timeoutSec)) return { error: `timeoutMinutes must be one of ${TASK_TIMEOUT_CHOICES_MIN.join(', ')}` }
    const kept = current?.task?.slug === slug ? current.task.values : {}
    return { ...script, task: { slug, values: values ? valuesByField(values) : kept } }
}
