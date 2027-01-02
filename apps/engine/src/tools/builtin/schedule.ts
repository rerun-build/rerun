import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import { engineSlug, agentScriptInputSchema, agentTaskInputSchema, providerSchema, scriptOfInput, scriptOfTaskInput, scriptRunsOnRef, sessionSourceSchema, threadOriginOf, validTimeZone, type AgentScriptInput, type AgentTaskInput, type ScheduleScript, SCRIPT_NO_LIMIT_SEC } from '@rerun/contracts'
import { deleteSchedule, listSchedules, readSchedule, routineKindText, scheduleExists, updateScheduleAt, writeSchedule, type Schedule } from '../../schedules/loader.js'
import { dueAt, isValidCron, isValidTimezone, nextRunAt, scheduleTimingText, scheduleWeeksText, scheduleZoneText, weeksRefusal } from '../../schedules/cron.js'
import { isValidScriptFolder, scriptLimitRefusal } from '../../schedules/script-run.js'
import { computerSettingsRefusal, coworkerView } from '../../remote/policy.js'
import { scriptComputer } from '../../schedules/script-remote.js'
import { routineTaskRefusal } from '../../schedules/task-routine.js'
import { timeoutLabel } from '../../schedules/script-result.js'
import { remoteComputersEnabled } from '../../config/env.js'
import { refusedCommand } from '../../remote/command-policy.js'
import { listComputerViews } from '../../remote/registry.js'
import { assertCommandAllowed } from '../sandbox.js'
import type { RunContext } from '../../runtime/context.js'
import { getSession } from '../../db/repos/sessions.js'
import { AUTOMATION_EFFORT_INPUT, PROVIDER_WITHOUT_MODEL, automationEffortRefusal, pinnedModel, savedEffortText } from './automation-model.js'
import { offersComputer } from './computer.js'
import { unknownComputer } from './remote-common.js'

const SCHEDULE_CREATE_DESCRIPTION =
    'Schedule a task to run without a user message: cron to recur, runAt (ISO 8601) for a one-shot. Something to do once ("at 7pm") is runAt, never a cron. Every few weeks ("every other Monday") is a weekly cron with everyWeeks, never a weekly run that checks the date. A one-shot deletes itself once it succeeds. The body is what you run when it fires. With script, the body is a shell command run as it is, with no model and no credit: use it for a fixed command that needs no judgement (run a script, a backup, a sync). Each run keeps its exit code and output, and the team hears of a failure. Created from a chat, you decide with inThisConversation where its runs go: here when it follows up this conversation and needs its context (a reminder, a check on what was just asked, "watch this here"), a thread of its own when it is work that stands alone (a daily digest, a recurring sweep). If the request leaves you unsure, ask the person before creating it.'

const CONVERSATION_CHOICE =
    'Nothing created: you are in a chat, so say where its runs go. inThisConversation true when it follows up this conversation and needs its context, false when it is work that stands alone in a thread of its own. If the request does not tell you, ask the person first.'

const BOTH_TIMINGS = 'Provide only one of cron or runAt, not both.'

const EVERY_WEEKS_INPUT = z
    .number()
    .int()
    .optional()
    .describe("With a cron: run it only one week out of this many, e.g. 2 for every other week (the cron says the days and the time, in the routine's timezone). 1 goes back to every week.")
const WEEKS_FROM_INPUT = z.string().optional().describe('With everyWeeks: a date (YYYY-MM-DD) in the first week it runs. Left out, the week of its next run.')

const createInput = z.object({
    name: z.string(),
    description: z.string().describe('One line describing the routine'),
    body: z.string().describe('The instruction to run when the task fires, or the shell command of a script'),
    cron: z.string().optional().describe("Cron expression, e.g. '0 8 * * *'"),
    runAt: z.string().optional().describe('ISO 8601 timestamp for a one-shot task'),
    timezone: z.string().optional().describe("IANA timezone, e.g. 'Europe/Paris'. Leave it out to use the workspace's time zone."),
    everyWeeks: EVERY_WEEKS_INPUT,
    weeksFrom: WEEKS_FROM_INPUT,
    provider: providerSchema.optional().describe('Model provider to run this task under. Only with a model, and only for a provider plugged into this box.'),
    model: z.string().optional().describe("Model id to run this task under, e.g. 'claude-opus-4-8'. Only if the user asks for one: left out, the task follows your model."),
    effort: AUTOMATION_EFFORT_INPUT,
    script: agentScriptInputSchema.optional().describe('Run the body as a shell command, with no model. Ignored next to provider, model or checkIn.'),
    inThisConversation: z.boolean().optional().describe('Required from a chat: true runs it in this conversation as its follow-up, false in a thread of its own.'),
})

const CHECK_IN_CREATE_DESCRIPTION =
    'Set a check-in: a promise to come back to something, runAt (ISO 8601) for once or cron to recur. When it fires you wake in a check-in, which only reads, and you write to the person only if there is something to say. The body says what you will look at and for whom. Routines are off in this workspace: a check-in is the only thing you can schedule.'

// What a promise to come back takes: no model, no script, never the conversation it was made in.
const checkInCreateInput = createInput.pick({ name: true, description: true, body: true, cron: true, runAt: true, timezone: true })

// Only the Chief of Staff keeps a promise this way.
const foremanCreateInput = createInput.extend({
    checkIn: z.boolean().optional().describe('true for a promise to come back to something: when it fires you wake in a check-in, which only reads, and you write to the person only if there is something to say. The body says what you will look at and for whom.'),
})

const TASK_INPUT = agentTaskInputSchema
    .optional()
    .describe('Run a task the user showed you, in your browser, with no model and no credit, instead of an instruction: leave body empty. It sends for real at every run, with the same values, and stops with a failure the team hears of at the first step the site does not allow. A value you were not given is asked for, never made up.')

type Runs = 'is an instruction' | 'runs a command' | 'runs a shown task'
const runsOf = ({ kind, script }: Pick<Schedule, 'kind' | 'script'>): Runs => (script?.task ? 'runs a shown task' : kind === 'script' ? 'runs a command' : 'is an instruction')

async function settledTask(agentId: string, input: AgentTaskInput, current: ScheduleScript | null): Promise<{ script: ScheduleScript } | { refusal: string }> {
    const script = scriptOfTaskInput(input, current)
    if ('error' in script) return { refusal: `${script.error}; nothing changed.` }
    const refused = script.task ? await routineTaskRefusal(agentId, script.task) : null
    return refused ? { refusal: `${refused} Nothing changed.` } : { script }
}

// A script runs what the coworker could run itself: its own shell on the workspace machine, its
// tools of a linked computer there, where the owner's settings still decide at each run.
async function settledScript(ctx: RunContext, command: string, input: AgentScriptInput, current: ScheduleScript | null): Promise<{ script: ScheduleScript; warning: string | null } | { refusal: string }> {
    const runsOnRef = scriptRunsOnRef(input, current)
    const cfg = ctx.agent.config.tools

    if (!runsOnRef) {
        if (!cfg.shell) return { refusal: 'You have no shell, so you cannot set up a command on the workspace machine. A member sets it up from the routine in the app.' }
        const script = scriptOfInput(input, current, null)
        if ('error' in script) return { refusal: `${script.error}; nothing changed.` }
        const limitRefused = scriptLimitRefusal(script)
        if (limitRefused) return { refusal: `${limitRefused} Nothing changed.` }
        if (!isValidScriptFolder(script.folder)) return { refusal: `The folder must be inside shared/ or workspace/: ${script.folder}. Nothing changed.` }
        try {
            assertCommandAllowed(command)
        } catch (err) {
            return { refusal: `${(err as Error).message}. Nothing changed.` }
        }
        return { script, warning: null }
    }

    if (!cfg.remoteComputers || !remoteComputersEnabled()) return { refusal: 'You do not reach the linked computers, so you cannot set up a command on one. A member sets it up from the routine in the app.' }
    const { view, known } = await scriptComputer(runsOnRef)
    if (!view) return { refusal: unknownComputer(runsOnRef, known) }
    const refused = refusedCommand(command, view)
    if (refused) return { refusal: `Not set up on #${view.handle}: ${refused}.` }
    const script = scriptOfInput(input, current, view.id)
    if ('error' in script) return { refusal: `${script.error}; nothing changed.` }
    const limitRefused = scriptLimitRefusal(script)
    if (limitRefused) return { refusal: `${limitRefused} Nothing changed.` }
    return { script, warning: computerSettingsRefusal(coworkerView(view, ctx.agent.id), command) }
}

function savedScript(action: string, slug: string, warning: string | null): string {
    return warning ? `${action} schedule ${slug}, but it will fail as things stand: ${warning} Tell the user what to change.` : `${action} schedule ${slug}`
}

// A chat with a person only, never another coworker's call. Someone writing, or a routine carrying on
// the conversation it was asked in, is in a chat whatever the thread, that of a routine or a check-in
// included (RER-1368). Any other run with nobody there (a routine in its own thread, a check-in, a
// webhook, the end of a job or a call) is told by where its thread came from.
async function chatWithPerson(ctx: RunContext): Promise<string | null> {
    if (ctx.called) return null
    const session = await getSession(ctx.agent.id, ctx.sessionId)
    if (!session) return null
    if (!ctx.unattended || ctx.inConversation) return session.id
    const source = sessionSourceSchema.safeParse(session.source)
    return source.success && threadOriginOf(source.data) === 'chat' ? session.id : null
}

async function computerLabel(runsOn: string): Promise<string> {
    const view = (await listComputerViews()).find(computer => computer.id === runsOn)
    return view ? `#${view.handle}` : runsOn
}

// Since when a routine is due and held back by the run that reads it, as `startRoutine` decides: one
// screen per coworker, and one run at a time in a conversation. A command or a check-in starts beside it.
function heldByThisRun(ctx: RunContext, schedule: Schedule, now: Date): Date | null {
    const due = dueAt(schedule, now)
    if (!due || due > now) return null
    if (schedule.script) return schedule.script.task ? due : null
    if (schedule.checkIn && !schedule.conversationId) return null
    return schedule.conversationId === ctx.sessionId || offersComputer(ctx.agent.config) ? due : null
}

// `checkInsOnly`: the organization switched routines off, and the Chief of Staff still keeps its
// promises to come back to something. It reads its routines and creates nothing else. `runsTasks`: the user
// showed it a task a routine can run.
export function scheduleTools(ctx: RunContext, { checkInsOnly = false, runsTasks = false }: { checkInsOnly?: boolean; runsTasks?: boolean } = {}): ToolSet {
    const id = ctx.agent.id
    // The type keeps it optional: a coworker shown nothing is not told of it.
    const taskField = (runsTasks ? { task: TASK_INPUT } : {}) as { task: typeof TASK_INPUT }
    const foreman = ctx.agent.config.kind === 'foreman'
    const workspaceTimezone = validTimeZone(ctx.agent.config.timezone)
    const create = async ({ name, description, body, cron, runAt, timezone: givenTimezone, everyWeeks, weeksFrom, provider, model, effort, checkIn, script, task, inThisConversation }: z.infer<typeof foremanCreateInput> & { task?: AgentTaskInput }) => {
        if (!cron && !runAt) return 'Provide either cron (recurring) or runAt (one-shot).'
        if (cron && runAt) return BOTH_TIMINGS
        if (cron && !isValidCron(cron)) return `Invalid cron expression: ${cron}`
        const weeksError = weeksRefusal({ everyWeeks, weeksFrom }, Boolean(cron))
        if (weeksError) return weeksError
        if (runAt && Number.isNaN(new Date(runAt).getTime())) return `Invalid runAt timestamp: ${runAt}`
        if (givenTimezone && !isValidTimezone(givenTimezone)) return `Invalid timezone: ${givenTimezone}. Use an IANA name, e.g. 'Europe/Paris' or 'America/New_York'.`
        if (task && (provider || model || effort || checkIn || script)) return 'A shown task runs with no model and no command: leave provider, model, effort, checkIn and script out. Nothing changed.'
        if (!task && !body.trim()) return 'Give the body: what to run when it fires.'
        const slug = engineSlug(name)
        // A script never runs a model: a script block next to one is a field the model filled, not a command.
        const namesModel = Boolean(provider || model || checkIn)
        const scriptInput = namesModel ? undefined : script
        // A linked computer is never a default a model fills in: that one was meant to run as a script.
        if (namesModel && script && scriptRunsOnRef(script, null)) return 'A script runs no model, and this one names a computer: leave provider, model and checkIn out to run it there as a script, or leave script out for an instruction. Nothing changed.'
        if (scriptInput && effort) return 'A script runs no model: leave effort out. Nothing changed.'
        const existing = scheduleExists(id, slug) ? await readSchedule(id, slug) : null
        // A routine created again under the same name keeps its zone: only a new one takes the workspace's.
        const timezone = givenTimezone || (existing ? undefined : workspaceTimezone)
        const runs: Runs = task ? 'runs a shown task' : scriptInput ? 'runs a command' : 'is an instruction'
        if (existing && runsOf(existing) !== runs) return `A routine called ${name} already exists (${slug}) and ${runsOf(existing)}: change it with schedule_update, or pick another name.`
        if (task) {
            const settled = await settledTask(id, task, existing?.script ?? null)
            if ('refusal' in settled) return settled.refusal
            const schedule = await writeSchedule(id, { name, description, body: '', cron, runAt, timezone, everyWeeks, weeksFrom, kind: 'script', script: settled.script }, ctx.author)
            return `Created schedule ${schedule.slug}: it runs the shown task ${task.slug} in your browser, with no model`
        }
        if (scriptInput) {
            const settled = await settledScript(ctx, body, scriptInput, existing?.script ?? null)
            if ('refusal' in settled) return settled.refusal
            const schedule = await writeSchedule(id, { name, description, body, cron, runAt, timezone, everyWeeks, weeksFrom, kind: 'script', script: settled.script }, ctx.author)
            return savedScript('Created', `${schedule.slug}: a script, its body runs as a shell command with no model`, settled.warning)
        }
        const pin = await pinnedModel(ctx, provider, model)
        if ('refusal' in pin) return pin.refusal
        const effortRefused = automationEffortRefusal(ctx, effort, pin)
        if (effortRefused) return effortRefused
        const chat = await chatWithPerson(ctx)
        if (chat && inThisConversation === undefined) return CONVERSATION_CHOICE
        const conversationId = inThisConversation ? chat : null
        const schedule = await writeSchedule(id, { name, description, body, cron, runAt, timezone, everyWeeks, weeksFrom, ...pin, effort, ...(foreman && checkIn ? { checkIn: true } : {}), conversationId }, ctx.author)
        const notes = [
            schedule.conversationId ? 'it runs in this conversation' : '',
            inThisConversation && !schedule.conversationId ? 'it runs in a thread of its own, as this is no chat with a person' : '',
            schedule.checkIn && !schedule.conversationId ? 'it wakes you in a check-in' : '',
            script ? 'an instruction run by a model, the script block was ignored since a script runs no model' : '',
            savedEffortText(effort, schedule),
        ].filter(Boolean)
        return notes.length ? `Created schedule ${schedule.slug}: ${notes.join('; ')}` : `Created schedule ${schedule.slug}`
    }
    const tools = {
        schedule_list: tool({
            description: 'List your scheduled tasks (cron and one-shot), without their bodies: read one in full with schedule_get.',
            inputSchema: z.object({}),
            execute: async () => {
                const schedules = await listSchedules(id)
                if (schedules.length === 0) return 'No scheduled tasks yet.'
                const now = new Date()
                return schedules
                    .map(s => {
                        const trigger = scheduleTimingText(s)
                        const next = heldByThisRun(ctx, s, now) ? 'due, starts once your current run ends' : `next ${nextRunAt(s, now) ?? 'never'}`
                        const state = s.enabled ? next : 'disabled'
                        return `- ${s.name} (${s.slug}): ${routineKindText(s)}${trigger}, ${state}`
                    })
                    .join('\n')
            },
        }),
        schedule_get: tool({
            description: 'Read one scheduled task in full, including the instruction body it runs when it fires. Always call this before changing a body, so you edit what is actually there instead of rewriting it from memory.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!scheduleExists(id, slug)) return `Schedule not found: ${slug}`
                const schedule = await readSchedule(id, slug)
                const now = new Date()
                const heldSince = heldByThisRun(ctx, schedule, now)
                const nextRun = heldSince
                    ? `due since ${heldSince.toISOString()}, waiting for your current run to end: it starts within 30 seconds after that, so waiting for it or reading it again in this run is no use.`
                    : (nextRunAt(schedule, now) ?? 'never')
                const lines = [
                    `${schedule.name} (${schedule.slug})`,
                    schedule.description ? `Description: ${schedule.description}` : '',
                    schedule.cron ? `Cron: ${schedule.cron}` : `Runs once at: ${schedule.runAt}`,
                    schedule.cron ? `Timezone: ${scheduleZoneText(schedule)}` : schedule.timezone ? `Timezone: ${schedule.timezone}` : '',
                    schedule.everyWeeks ? `Runs ${scheduleWeeksText(schedule)}` : '',
                    `Enabled: ${schedule.enabled}`,
                    schedule.enabled ? `Next run: ${nextRun}` : '',
                    schedule.lastRunAt ? `Last run: ${schedule.lastRunAt}` : '',
                    schedule.model ? `Model: ${schedule.model}${schedule.provider ? ` (${schedule.provider})` : ''}` : '',
                    schedule.effort ? `Effort: ${schedule.effort}` : '',
                    schedule.conversationId ? 'Runs in the conversation it was created from' : '',
                    schedule.checkIn && !schedule.conversationId ? 'Wakes you in a check-in' : '',
                    schedule.script?.task ? `Runs the shown task ${schedule.script.task.slug} in your browser without a model, stopped after ${schedule.script.timeoutSec / 60} min, notifies ${schedule.script.notify === 'always' ? 'every run' : 'only a failure'}` : '',
                    schedule.script && !schedule.script.task
                        ? `Runs a command without a model, on ${schedule.script.runsOn ? `the linked computer ${await computerLabel(schedule.script.runsOn)}` : 'the workspace machine'}, in ${schedule.script.folder || 'its working folder'}, ${schedule.script.timeoutSec === SCRIPT_NO_LIMIT_SEC ? 'with no limit' : `stopped after ${timeoutLabel(schedule.script.timeoutSec)}`}, notifies ${schedule.script.notify === 'always' ? 'every run' : 'only a failure'}`
                        : '',
                    '',
                    schedule.script?.task ? `Values it gives: ${JSON.stringify(schedule.script.task.values)}` : schedule.script ? `Command: ${schedule.body}` : schedule.body,
                ]
                return lines.filter(Boolean).join('\n')
            },
        }),
        schedule_create: foreman ? tool({ description: SCHEDULE_CREATE_DESCRIPTION, inputSchema: foremanCreateInput.extend(taskField), execute: create }) : tool({ description: SCHEDULE_CREATE_DESCRIPTION, inputSchema: createInput.extend(taskField), execute: create }),
        schedule_update: tool({
            description:
                'Update an existing scheduled task (name, description, cron, runAt, timezone, everyWeeks, provider, model, effort, script settings, or enable/disable it). To rename a routine, pass name here: it keeps its slug and its runs. Never delete and recreate it to rename it. An instruction stays an instruction and a script stays a script: delete and recreate to change that. Passing body overwrites the entire instruction body, discarding all of its existing content: use it ONLY for a deliberate full rewrite of a body you have just read with schedule_get, never for one you reconstructed from memory. For ANY partial change to the body, use schedule_edit instead.',
            inputSchema: z.object({
                slug: z.string(),
                name: z.string().trim().min(1).max(120).optional().describe('New display name. The slug, the schedule and the run history stay as they are.'),
                description: z.string().optional(),
                body: z.string().optional(),
                cron: z.string().optional().describe('Makes it recurring from its next time: its one-off date is dropped. Never with runAt.'),
                runAt: z.string().optional().describe('Makes it a one-off at this ISO 8601 date: its cron is dropped. A one-off that already ran, given a later date, is switched back on and runs again then.'),
                timezone: z.string().optional(),
                everyWeeks: EVERY_WEEKS_INPUT,
                weeksFrom: WEEKS_FROM_INPUT,
                enabled: z.boolean().optional(),
                provider: providerSchema.optional().describe('Model provider to run this task under. Only with a model, and only for a provider plugged into this box.'),
                model: z.string().optional().describe("Model id to run this task under, e.g. 'claude-opus-4-8'. Only if the user asks for one."),
                effort: AUTOMATION_EFFORT_INPUT,
                script: agentScriptInputSchema.optional().describe('Change where and how a script runs. Only on a script.'),
                ...taskField,
            }),
            execute: async ({ slug, name, description, body, cron, runAt, timezone, everyWeeks, weeksFrom, enabled, provider, model, effort, script, task }) => {
                if (!scheduleExists(id, slug)) return `Schedule not found: ${slug}`
                if (cron && runAt) return BOTH_TIMINGS
                if (cron && !isValidCron(cron)) return `Invalid cron expression: ${cron}`
                if (runAt && Number.isNaN(new Date(runAt).getTime())) return `Invalid runAt timestamp: ${runAt}`
                if (timezone && !isValidTimezone(timezone)) return `Invalid timezone: ${timezone}. Use an IANA name, e.g. 'Europe/Paris' or 'America/New_York'.`
                if (provider && !model) return PROVIDER_WITHOUT_MODEL
                const pin = model ? await pinnedModel(ctx, provider, model) : {}
                if ('refusal' in pin) return pin.refusal
                const current = await readSchedule(id, slug)
                const weeksError = weeksRefusal({ everyWeeks, weeksFrom }, runAt ? false : Boolean(cron ?? current.cron))
                if (weeksError) return weeksError
                if (current.kind === 'script' && (model !== undefined || provider !== undefined || effort)) return 'A script runs no model: leave provider, model and effort out. Nothing changed.'
                const effortRefused = automationEffortRefusal(ctx, effort, pin, current)
                if (effortRefused) return effortRefused
                if (current.kind !== 'script' && script) return `${slug} is an instruction: to run a command instead, delete it and create a script. Nothing changed.`
                const runs = runsOf(current)
                if (task && runs !== 'runs a shown task') return `${slug} ${runs}: to run a shown task instead, delete it and create it again with task. Nothing changed.`
                if (runs === 'runs a shown task' && (script || body !== undefined)) return `${slug} runs a shown task: change it with task, and leave body and script out. Nothing changed.`
                let warning: string | null = null
                let nextScript: ScheduleScript | undefined
                if (task) {
                    const settled = await settledTask(id, task, current.script)
                    if ('refusal' in settled) return settled.refusal
                    nextScript = settled.script
                } else if (current.kind === 'script' && (script || body !== undefined)) {
                    const settled = await settledScript(ctx, body ?? current.body, script ?? {}, current.script)
                    if ('refusal' in settled) return settled.refusal
                    warning = settled.warning
                    nextScript = settled.script
                }
                const saved = await updateScheduleAt(id, slug, { name, description, body, cron, runAt, timezone, everyWeeks, weeksFrom, enabled, ...pin, effort, ...(nextScript ? { script: nextScript } : {}) })
                const renamed = name !== undefined && name !== current.name ? `; renamed to "${name}", slug and run history unchanged` : ''
                const effortText = savedEffortText(effort, saved)
                const changes = `${renamed}${effortText && `; ${effortText}`}`
                if (warning) return savedScript('Updated', `${slug}${changes}`, warning)
                if (body !== undefined && body !== current.body) return `Updated schedule ${slug} (body replaced: ${current.body.length} → ${body.length} chars)${changes}`
                return `Updated schedule ${slug}${changes}`
            },
        }),
        schedule_edit: tool({
            description:
                'Make a surgical edit to a scheduled task body by replacing an exact string — this is the default way to change a body and it preserves everything else. Read the body with schedule_get first so oldString is an exact excerpt. Prefer this over schedule_update for any partial change. By default oldString must match exactly once.',
            inputSchema: z.object({
                slug: z.string(),
                oldString: z.string().describe('The exact text to replace'),
                newString: z.string().describe('The text to insert in its place'),
                replaceAll: z.boolean().default(false).describe('Replace every occurrence instead of requiring a unique match'),
            }),
            execute: async ({ slug, oldString, newString, replaceAll }) => {
                if (!scheduleExists(id, slug)) return `Schedule not found: ${slug}`
                if (oldString === newString) return 'oldString and newString are identical; nothing to do.'
                const current = await readSchedule(id, slug)
                if (current.script?.task) return `${slug} runs a shown task and has no body to edit: change its values with schedule_update.`
                const occurrences = current.body.split(oldString).length - 1
                if (occurrences === 0) return `oldString not found in ${slug}. Call schedule_get to read the current body, then retry with an exact excerpt of it. Never fall back to rewriting the whole body from memory.`
                if (occurrences > 1 && !replaceAll) return `oldString matches ${occurrences} times in ${slug}; pass replaceAll or provide a more specific string.`
                const body = replaceAll ? current.body.split(oldString).join(newString) : current.body.replace(oldString, newString)
                // A script's command is checked again when it changes, as when it was set up.
                const checked = current.kind === 'script' ? await settledScript(ctx, body, {}, current.script) : null
                if (checked && 'refusal' in checked) return checked.refusal
                await updateScheduleAt(id, slug, { body })
                const edited = `Edited schedule ${slug} (${occurrences} replacement${occurrences === 1 ? '' : 's'})`
                return checked?.warning ? `${edited}, but it will fail as things stand: ${checked.warning} Tell the user what to change.` : edited
            },
        }),
        schedule_delete: tool({
            description: 'Delete a scheduled task. Never to rename it: schedule_update with name keeps its slug and its runs.',
            inputSchema: z.object({ slug: z.string() }),
            execute: async ({ slug }) => {
                if (!scheduleExists(id, slug)) return `Schedule not found: ${slug}`
                await deleteSchedule(id, slug)
                return `Deleted schedule ${slug}`
            },
        }),
    }
    if (!checkInsOnly) return tools
    return {
        schedule_list: tools.schedule_list,
        schedule_get: tools.schedule_get,
        schedule_create: tool({ description: CHECK_IN_CREATE_DESCRIPTION, inputSchema: checkInCreateInput, execute: ({ name, description, body, cron, runAt, timezone }) => create({ name, description, body, cron, runAt, timezone, checkIn: true, inThisConversation: false }) }),
    }
}
