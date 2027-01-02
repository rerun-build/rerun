import 'server-only'

import { FOREMAN_AGENT_ID, isUuid } from '@rerun/contracts'

import type { Actor } from '@/app/api/_auth/access'
import { assertTakesNote, GENERAL_THREAD, notePosted, noteTextOf } from '@/lib/chat/thread-note'
import { requireString } from '@/lib/mcp/args'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ensureForemanAgentRow } from './agent-row'
import { sendForemanTurnAsMember } from './member-turn'

const TARGET_COLUMNS = ['id', 'engine_session_id', 'source', 'status', 'channel', 'archived_at'] as const

// The Chief of Staff writes in another of the member's own conversations with it, when they ask: never in
// another member's, which reads as one that does not exist.
export async function postForemanNote(actor: Actor, args: Record<string, unknown>) {
    if (actor.kind !== 'user') throw new Error('Another conversation is written in only when a member of the workspace asks for it: here, say it in your answer.')
    const message = noteTextOf(args)
    const sessionId = requireString(args.sessionId, 'sessionId')
    const fromSessionId = requireString(args.currentSessionId, 'currentSessionId')
    const toGeneral = sessionId === GENERAL_THREAD
    if (!toGeneral && !isUuid(sessionId)) throw notTheirs(sessionId)

    const supabase = createServiceRoleClient()
    const agentId = await ensureForemanAgentRow(supabase, actor.workspaceId)
    const { data: row, error } = await selectMaybeSingle(supabase, 'sessions', TARGET_COLUMNS, { agent_id: agentId, owner_user_id: actor.userId, ...(toGeneral ? { kind: 'general' } : { id: sessionId }) })
    if (error) throw error
    if (!row) throw toGeneral ? new Error('The user has not opened General with you yet: there is nothing to write in.') : notTheirs(sessionId)
    if (row.engine_session_id === fromSessionId) throw new Error('This is the conversation you are in: write it in your answer.')
    assertTakesNote(row)

    await sendForemanTurnAsMember(actor, message, row.id, { noteFrom: fromSessionId })
    return notePosted(sessionId)
}

const notTheirs = (sessionId: string) => new Error(`No conversation ${sessionId} of theirs with you. list_conversations with agentId "${FOREMAN_AGENT_ID}" gives them.`)
