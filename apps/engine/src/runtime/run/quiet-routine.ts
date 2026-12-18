import { parseScheduledRun } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { forgetCliThread } from '../../agents/cli-threads.js'
import { listMessages, truncateSessionFrom } from '../../db/repos/messages.js'
import type { MessageRow } from '../../db/schema.js'
import { logger } from '../../lib/logger.js'
import { findPendingHitl } from '../../tools/builtin/hitl.js'
import { routineInConversation, type RunTrigger } from '../context.js'

// A routine's run in its conversation whose attempt said it found nothing new, and asks nothing of
// anyone (RER-1295): the conversation keeps none of its turn.
export function ranQuiet(trigger: RunTrigger, nothingNew: boolean, messages: ModelMessage[]): boolean {
    return nothingNew && routineInConversation(trigger) && !findPendingHitl(messages)
}

const isMarkerOf = (row: MessageRow, slug: string): boolean => {
    if (row.role !== 'user') return false
    const content = JSON.parse(row.contentJson) as unknown
    const parts = Array.isArray(content) ? content : [{ type: 'text', text: content }]
    return parts.some(part => part?.type === 'text' && typeof part.text === 'string' && parseScheduledRun(part.text)?.slug === slug)
}

// Only the first attempt wrote the routine's message: a backup, or the run back from its pause on a
// plan limit, finds it as the last message of the session from a person's side, since nobody could
// write in between.
async function routineMarkerId(agentId: string, sessionId: string, slug: string): Promise<string | null> {
    const last = (await listMessages(agentId, sessionId)).findLast(row => row.role === 'user')
    return last && isMarkerOf(last, slug) ? last.id : null
}

// From the routine's own message on: nothing the run said is written, and a CLI that kept its thread
// reads the conversation again without it.
export async function dropQuietTurn(agentId: string, sessionId: string, slug: string, requestRow: MessageRow | void | undefined): Promise<void> {
    const from = requestRow?.id ?? (await routineMarkerId(agentId, sessionId, slug))
    if (from) await truncateSessionFrom(agentId, sessionId, from)
    else logger.warn({ agent: agentId, session: sessionId, routine: slug }, 'the message of a quiet routine run was not found, its turn stays')
    forgetCliThread(agentId, sessionId)
}
