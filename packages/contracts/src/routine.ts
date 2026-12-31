import { z } from 'zod'

import { addonSlugSchema } from './addons.js'
import { EVERY_WEEKS_MAX } from './schedule-weeks.js'

// A coworker's scheduled tasks and triggers as one list, the way the web's Routines tile groups them.
export const routineKindSchema = z.enum(['schedule', 'trigger'])
export type RoutineKind = z.infer<typeof routineKindSchema>

// `cronLabel` is the cron already put in words by the hub; `runAt` is left as an instant so the phone
// shows it in its own time zone. A trigger has neither: it fires on its webhook.
export const routineViewSchema = z.object({
    kind: routineKindSchema,
    slug: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    cronLabel: z.string().nullable(),
    runAt: z.string().nullable(),
    timezone: z.string().nullable(),
    // The add-on a trigger belongs to: it is set there, and is not deleted on its own.
    addon: addonSlugSchema.nullable().optional(),
    // A trigger started by the iMessages a linked Mac receives: the conversations it listens to, `names`
    // null for any of them.
    messages: z.object({ names: z.array(z.string()).nullable() }).nullable().optional(),
})
export type RoutineView = z.infer<typeof routineViewSchema>

export const routinesViewSchema = z.object({ routines: z.array(routineViewSchema) })
export type RoutinesView = z.infer<typeof routinesViewSchema>

// What the phone edits of one routine: its name, when it runs, what it does. `script` is a routine that
// runs a command rather than instructions: its body is not edited from the phone. `canRename` is false on
// an engine older than renaming.
export const routineDetailSchema = routineViewSchema.extend({
    cron: z.string().nullable(),
    everyWeeks: z.number().int().nullable(),
    // Left out by a hub older than RER-1655, which takes neither a date nor weeks: the app then shows when
    // the routine runs without changing it.
    weeksFrom: z.string().nullable().optional(),
    body: z.string(),
    script: z.boolean(),
    canRename: z.boolean(),
})
export type RoutineDetail = z.infer<typeof routineDetailSchema>

// A build older than RER-1297 sends `enabled` alone, one older than RER-1655 no `runAt` nor `everyWeeks`.
// A trigger refuses all three timings: it fires on its webhook. `everyWeeks: 1` is every week.
export const updateRoutineSchema = z
    .object({
        enabled: z.boolean().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        cron: z.string().trim().min(9).max(100).optional(),
        runAt: z.iso.datetime({ offset: true }).optional(),
        everyWeeks: z.number().int().min(1).max(EVERY_WEEKS_MAX).optional(),
        body: z.string().max(20_000).optional(),
    })
    .refine(input => Object.values(input).some(value => value !== undefined), { message: 'Send something to change' })
    .refine(input => input.runAt === undefined || (input.cron === undefined && input.everyWeeks === undefined), { message: 'A routine runs once or on a cron, not both' })
export type UpdateRoutineInput = z.infer<typeof updateRoutineSchema>

// `sessionId` is the hub's conversation the run writes in, opened like any other. Null when the caller
// has none to open: a script, a check-in of the Chief of Staff that has not spoken yet, or a thread of
// the Chief of Staff another member reads.
export const routineRunSchema = z.object({ runId: z.string(), sessionId: z.string().nullable() })
export type RoutineRun = z.infer<typeof routineRunSchema>
