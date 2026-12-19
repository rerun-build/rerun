import { agentScriptInputSchema, scriptOfInput, scriptRunsOnRef, type AgentScriptInput, type ScheduleScript } from '@rerun/contracts'
import { z } from 'zod'

import {
    createSchedule as engineCreateSchedule,
    deleteSchedule as engineDeleteSchedule,
    getSchedule as engineGetSchedule,
    listSchedules as engineListSchedules,
    runScheduleNow as engineRunScheduleNow,
    supportsScheduleRename,
    supportsScheduleWeeks,
    supportsScriptRoutines,
    updateSchedule as engineUpdateSchedule,
} from '@/lib/engine/client'
import { mcpArg, parseArgs, requireConfirmation, requireString } from '@/lib/mcp/args'

import { resolveAgentTarget } from '../chat.service'
import { followCoworker } from '../notification-audience.service'
import { agentIdArgs, agentSlugArgs, type AccountToolHandler } from './context'
import { automationEffort, checkedModelPin, namesModelPin } from './model-pin'

function readScriptInput(value: unknown): AgentScriptInput | undefined {
    if (value === undefined || value === null) return undefined
    const parsed = agentScriptInputSchema.safeParse(value)
    if (!parsed.success) throw new Error(`script: ${parsed.error.issues.map(issue => `${issue.path.join('.') || 'value'} ${issue.message}`).join('; ')}`)
    return parsed.data
}

function scriptOf(input: AgentScriptInput, current: ScheduleScript | null): ScheduleScript {
    const script = scriptOfInput(input, current, scriptRunsOnRef(input, current))
    if ('error' in script) throw new Error(`script: ${script.error}`)
    return script
}


// A name and a body are required only to create a task, so they are checked once the call is known
// to create one.
const upsertScheduleArgs = z.object({
    agentId: mcpArg.required('agentId'),
    slug: mcpArg.string(),
    script: mcpArg.read(readScriptInput),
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
        const { agentId, slug, script: scriptInput, everyWeeks, name, description, body, cron, runAt, timezone, weeksFrom, enabled } = parseArgs(upsertScheduleArgs, args)
        const { conn, engineAgentId } = await resolveAgentTarget(agentId, 'coworkers.edit', actor)
        if (scriptInput && (namesModelPin(args) || args.effort !== undefined)) throw new Error('A script runs no model: leave model, connectionId and effort out.')
        // An engine older than script routines would keep the command as an instruction for a model.
        if (scriptInput && !(await supportsScriptRoutines(conn))) throw new Error('This workspace runs an engine too old to run a command without a model: update it first.')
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
            if (!scriptInput) return await engineUpdateSchedule(conn, engineAgentId, slug, shared)
            const current = await engineGetSchedule(conn, engineAgentId, slug)
            if (current.kind !== 'script') throw new Error(`${slug} is an instruction: to run a command instead, delete it and create it again with script.`)
            return await engineUpdateSchedule(conn, engineAgentId, slug, { ...shared, script: scriptOf(scriptInput, current.script) })
        }

        if (!cron && !runAt) throw new Error('A new scheduled task needs either cron (recurring) or runAt (one-off)')

        const schedule = await engineCreateSchedule(conn, engineAgentId, {
            ...checked?.pin,
            ...(effort !== undefined ? { effort } : {}),
            name: requireString(name, 'name'),
            description,
            body: requireString(body, 'body'),
            cron,
            runAt,
            timezone,
            everyWeeks,
            weeksFrom,
            enabled,
            ...(scriptInput ? { kind: 'script' as const, script: scriptOf(scriptInput, null) } : {}),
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
