import { z } from 'zod'

// The runs of the routines a conversation carries on (RER-1186): those that wrote show as their own
// messages, those that found nothing new or failed fold into lines between the messages (RER-1295).
export const routineRunOutcomeSchema = z.enum(['wrote', 'nothing_new', 'failed'])
export type RoutineRunOutcome = z.infer<typeof routineRunOutcomeSchema>

// `error` is the engine's own words: each app puts them in the reader's (`friendlyError`).
export const conversationRoutineRunSchema = z.object({
    id: z.string(),
    at: z.string(),
    outcome: routineRunOutcomeSchema,
    error: z.string().nullable(),
})
export type ConversationRoutineRun = z.infer<typeof conversationRoutineRunSchema>

export const conversationRoutineSchema = z.object({
    slug: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    nextRunAt: z.string().nullable(),
    runs: z.array(conversationRoutineRunSchema),
})
export type ConversationRoutine = z.infer<typeof conversationRoutineSchema>

export const conversationRoutineRunsSchema = z.object({ routines: z.array(conversationRoutineSchema) })
export type ConversationRoutineRuns = z.infer<typeof conversationRoutineRunsSchema>

export type RoutineRunLine =
    | { kind: 'quiet'; key: string; runs: string[]; next: string | null }
    | { kind: 'failed'; key: string; at: string; next: string | null; error: string | null }

// Where the folded lines go: under the last message written before them (-1: before the first one).
// A streak of quiet checks is broken by a message or a failure; only the last line of the conversation
// says when the routine runs next, and a failure says when it is tried again.
export function placeRoutineRuns(messageTimes: readonly (string | null | undefined)[], routines: readonly ConversationRoutine[]): Map<number, RoutineRunLine[]> {
    const times = messageTimes.map(time => (time ? Date.parse(time) : Number.NaN))
    const after = (at: string) => {
        const when = Date.parse(at)
        let index = -1
        times.forEach((time, i) => {
            if (!Number.isNaN(time) && time <= when) index = i
        })
        return index
    }
    const runs = routines
        .flatMap(routine => routine.runs.map((run, i) => ({ run, routine, next: routine.runs[i + 1]?.at ?? routine.nextRunAt })))
        .filter(({ run }) => run.outcome !== 'wrote')
        .sort((a, b) => Date.parse(a.run.at) - Date.parse(b.run.at))
    const placed = new Map<number, RoutineRunLine[]>()
    for (const { run, next } of runs) {
        const index = after(run.at)
        const lines = placed.get(index) ?? []
        const last = lines.at(-1)
        if (run.outcome === 'failed') lines.push({ kind: 'failed', key: run.id, at: run.at, next, error: run.error })
        else if (last?.kind === 'quiet') last.runs.push(run.at)
        else lines.push({ kind: 'quiet', key: run.id, runs: [run.at], next: null })
        placed.set(index, lines)
    }
    const lastIndex = Math.max(-1, ...placed.keys())
    const closing = placed.get(lastIndex)?.at(-1)
    if (closing?.kind === 'quiet' && lastIndex === messageTimes.length - 1) closing.next = soonestRun(routines)
    return placed
}

// With several routines in the conversation, the next check is the soonest of those still on.
function soonestRun(routines: readonly ConversationRoutine[]): string | null {
    return routines.reduce<string | null>((soonest, routine) => (routine.enabled && routine.nextRunAt && (!soonest || Date.parse(routine.nextRunAt) < Date.parse(soonest)) ? routine.nextRunAt : soonest), null)
}
