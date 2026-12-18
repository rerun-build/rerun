import { z } from 'zod'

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
    body: z.string(),
    script: z.boolean(),
    canRename: z.boolean(),
})
export type RoutineDetail = z.infer<typeof routineDetailSchema>

// A build older than RER-1297 sends `enabled` alone. `cron` is refused on a trigger, which fires on its webhook.
export const updateRoutineSchema = z
    .object({
        enabled: z.boolean().optional(),
        name: z.string().trim().min(1).max(120).optional(),
        cron: z.string().trim().min(9).max(100).optional(),
        body: z.string().max(20_000).optional(),
    })
    .refine(input => Object.values(input).some(value => value !== undefined), { message: 'Send something to change' })
export type UpdateRoutineInput = z.infer<typeof updateRoutineSchema>

// `sessionId` is the hub's conversation the run writes in, opened like any other. Null when the caller
// has none to open: a script, a check-in of the Chief of Staff that has not spoken yet, or a thread of
// the Chief of Staff another member reads.
export const routineRunSchema = z.object({ runId: z.string(), sessionId: z.string().nullable() })
export type RoutineRun = z.infer<typeof routineRunSchema>
