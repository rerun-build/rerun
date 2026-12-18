import { tool, type ToolSet } from 'ai'
import { z } from 'zod'
import type { RunContext } from '../../runtime/context.js'

export const ROUTINE_NOTHING_NEW_TOOL = 'routine_nothing_new'

// Only on a recurring routine's run in the conversation it was created in: with nothing new, the run
// leaves no message there, and the conversation folds it into one line with the other quiet checks.
export function routineOutcomeTools(ctx: RunContext): ToolSet {
    const noteNothingNew = ctx.noteNothingNew
    if (!noteNothingNew) return {}
    return {
        [ROUTINE_NOTHING_NEW_TOOL]: tool({
            description: `Say that this check of the routine found nothing new since your last message in this conversation. Call it instead of writing, then end your turn without a word: nothing you write in this run is kept, and the person sees only that you checked. Never call it when there is something to tell them, a question to ask or an error to report.`,
            inputSchema: z.object({}),
            execute: async () => {
                noteNothingNew()
                return 'Noted. End your turn now, without writing anything.'
            },
        }),
    }
}
