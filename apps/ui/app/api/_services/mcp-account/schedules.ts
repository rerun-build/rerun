import { agentScriptInputSchema, agentTaskInputSchema, scriptOfInput, scriptOfTaskInput, scriptRunsOnRef, type ScheduleScript, isLongScriptLimit } from '@rerun/contracts'
import { z } from 'zod'

import {
    createSchedule as engineCreateSchedule,
    deleteSchedule as engineDeleteSchedule,
    getSchedule as engineGetSchedule,
    listSchedules as engineListSchedules,
    runScheduleNow as engineRunScheduleNow,
    supportsScheduleRename,
    supportsScheduleWeeks,
    supportsLongScripts,
    supportsScriptRoutines,
    supportsTaskRoutines,
    updateSchedule as engineUpdateSchedule,
} from '@/lib/engine/client'
import { mcpArg, parseArgs, requireConfirmation, requireString } from '@/lib/mcp/args'

import { resolveAgentTarget } from '../chat.service'
import { followCoworker } from '../notification-audience.service'
import { agentIdArgs, agentSlugArgs, type AccountToolHandler } from './context'
import { automationEffort, checkedModelPin, namesModelPin } from './model-pin'

const readObject =
    <T>(name: string, schema: z.ZodType<T>) =>
    (value: unknown): T | undefined => {
        if (value === undefined || value === null) return undefined
        const parsed = schema.safeParse(value)
        if (!parsed.success) throw new Error(`${name}: ${parsed.error.issues.map(issue => `${issue.path.join('.') || 'value'} ${issue.message}`).join('; ')}`)
        return parsed.data
    }

type RoutineRun = Pick<z.infer<typeof upsertScheduleArgs>, 'script' | 'task'>

// What a routine without a model runs: a command, or a task shown to its coworker. Undefined for an instruction.
function scriptOf({ script: scriptInput, task }: RoutineRun, current: ScheduleScript | null): ScheduleScript | undefined {
    if (!task && !scriptInput) return undefined
    const script = task ? scriptOfTaskInput(task, current) : scriptOfInput(scriptInput!, current, scriptRunsOnRef(scriptInput!, current))
    if ('error' in script) throw new Error(`${task ? 'task' : 'script'}: ${script.error}`)
    return script
}

// A name and a body are required only to create a task, so they are checked once the call is known
// to create one.
const upsertScheduleArgs = z.object({
    agentId: mcpArg.required('agentId'),
    slug: mcpArg.string(),
    script: mcpArg.read(readObject('script', agentScriptInputSchema)),
    task: mcpArg.read(readObject('task', agentTaskInputSchema)),
    everyWeeks: mcpArg.number(),
    name: mcpArg.string(),
    description: mcpArg.string(),
    body: mcpArg.stringOrEmpty(),
    cron: mcpArg.string(),
    runAt: mcpArg.string(),
    timezone: mcpArg.string(),
    weeksFrom: mcpArg.string(),
    enabled: mcpArg.boolean(),
})

export const scheduleTools: Record<string, AccountToolHandler> = {
    list_schedules: async ({ actor, args }) => {
        const { agentId } = parseArgs(agentIdArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        const schedules = await engineListSchedules(conn, engineAgentId)
        return { schedules }
    },

    upsert_schedule: async ({ actor, workspaceId, args, followerId, listConnections }) => {
        const { agentId, slug, script: scriptInput, task, everyWeeks, name, description, body, cron, runAt, timezone, weeksFrom, enabled } = parseArgs(upsertScheduleArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        if (task && (scriptInput || body || namesModelPin(args) || args.effort !== undefined)) throw new Error('A shown task runs no command and no model: leave script, body, model, connectionId and effort out.')
        if (task && !(await supportsTaskRoutines(conn))) throw new Error('This workspace runs an engine too old to run a shown task on a schedule: update it first.')
        if (scriptInput && (namesModelPin(args) || args.effort !== undefined)) throw new Error('A script runs no model: leave model, connectionId and effort out.')
        // An engine older than script routines would keep the command as an instruction for a model.
        if (scriptInput && !(await supportsScriptRoutines(conn))) throw new Error('This workspace runs an engine too old to run a command without a model: update it first.')
        if (scriptInput?.timeoutMinutes !== undefined && isLongScriptLimit(scriptInput.timeoutMinutes * 60) && !(await supportsLongScripts(conn))) throw new Error('The machine of this workspace runs a command for 1 h at most.')
        // An engine older than routines every N weeks would drop the cadence and run it every week.
        if ((everyWeeks ?? 1) > 1 && !(await supportsScheduleWeeks(conn))) throw new Error('This workspace runs an engine too old to run a routine every few weeks: update it first.')
        // An engine older than renaming in place would drop the new name and answer with the old one.
        if (slug && name !== undefined && !(await supportsScheduleRename(conn))) throw new Error('This workspace runs an engine too old to rename a routine: update it first.')
        const checked = await checkedModelPin(conn, engineAgentId, args, listConnections)
        const effort = await automationEffort(conn, engineAgentId, args, checked?.pin, async () => {
            if (!slug) return null
            const current = await engineGetSchedule(conn, engineAgentId, slug)
            if (current.kind === 'script') throw new Error(`${slug} is a script, which runs no model: leave model, connectionId and effort out.`)
            return current
        })

        const shared = { ...checked?.pin, ...(effort !== undefined ? { effort } : {}), name, description, body, cron, runAt, timezone, everyWeeks, weeksFrom, enabled }

        if (slug) {
            if (!scriptInput && !task) return await engineUpdateSchedule(conn, engineAgentId, slug, shared)
            const current = await engineGetSchedule(conn, engineAgentId, slug)
            const runsTask = !!current.script?.task
            if (runsTask !== !!task) throw new Error(runsTask ? `${slug} runs a shown task: change it with task, and leave body and script out.` : `${slug} does not run a shown task: to run one instead, delete it and create it again with task.`)
            if (scriptInput && current.kind !== 'script') throw new Error(`${slug} is an instruction: to run a command instead, delete it and create it again with script.`)
            return await engineUpdateSchedule(conn, engineAgentId, slug, { ...shared, script: scriptOf({ script: scriptInput, task }, current.script) })
        }

        if (!cron && !runAt) throw new Error('A new scheduled task needs either cron (recurring) or runAt (one-off)')

        const script = scriptOf({ script: scriptInput, task }, null)
        const schedule = await engineCreateSchedule(conn, engineAgentId, {
            ...checked?.pin,
            ...(effort !== undefined ? { effort } : {}),
            name: requireString(name, 'name'),
            description,
            body: task ? '' : requireString(body, 'body'),
            cron,
            runAt,
            timezone,
            everyWeeks,
            weeksFrom,
            enabled,
            ...(script ? { kind: 'script' as const, script } : {}),
        })
        await followCoworker(followerId, workspaceId, agentId)
        return schedule
    },

    run_schedule_now: async ({ actor, args }) => {
        const { agentId, slug } = parseArgs(agentSlugArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'use', actor)
        return await engineRunScheduleNow(conn, engineAgentId, slug)
    },

    delete_schedule: async ({ actor, args }) => {
        requireConfirmation(args, 'the scheduled task')
        const { agentId, slug } = parseArgs(agentSlugArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        await engineDeleteSchedule(conn, engineAgentId, slug)
        return { slug, deleted: true }
    },
}
