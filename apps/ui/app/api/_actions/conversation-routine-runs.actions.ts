'use server'

import { listConversationRoutineRuns } from '@/app/api/_services/conversation-routine-runs.service'
import type { ConversationRoutineRuns } from '@rerun/contracts'

// Null when the machine does not answer: the conversation shows its messages without the folded runs.
export async function listConversationRoutineRunsAction(sessionId: string): Promise<ConversationRoutineRuns | null> {
    try {
        return await listConversationRoutineRuns(sessionId)
    } catch {
        return null
    }
}
