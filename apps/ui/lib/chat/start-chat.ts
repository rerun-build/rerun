import { ORGANIZATION_AUTHOR_ID, SESSION_ARCHIVED, messageText, parseApprovalDecisions, parseThreadNote, sleep, type MessageAuthor } from '@rerun/contracts'

import { auditSourceOfRequest, recordAudit, type AuditAuthor, type AuditBy } from '@/app/api/_services/audit.service'
import { offersTeamRequests } from '@/lib/brand/connection'
import { transformEngineMessages } from '@/lib/chat/engine-history'
import { NOT_THE_COWORKERS_NOTE } from '@/lib/chat/thread-note'
import { chat, getSessionMessages } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { emitReplyWebhook } from '@/lib/webhooks/hub-events'
import { discardBody } from '@/lib/net/discard-body'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

export type ChatParams = Parameters<typeof chat>[2]

// A queued message leaves the moment the conversation reads as free on the client, but the engine
// only drops its session claim once the run has written its transcript and torn its provider down,
// which takes seconds on a CLI provider. So a 409 here is the normal path, not an incident.
export const QUEUED_RETRY_DELAYS_MS = [250, 500, 1_000, 1_500, 2_500, 4_000, 4_000, 4_000, 4_000, 4_000]

// `auditBy`: who decided, for a message with no author (an API key's), when it answers a card.
// `signal`: the request of the client that sent the message. Once that client is gone (the app left the
// screen, a stop), the retries end: it puts the message back in its queue, and a run started behind its
// back would answer the same message a second time (RER-1768).
// `answering`: the tool call of the card whose button sent the message, checked by the caller against
// the card the conversation waits on.
// `threadNote`: the coworker itself posts this message from another of its conversations.
export async function startChat(conn: EngineConnection, engineAgentId: string, chatParams: ChatParams, delays: readonly number[] | null, { auditBy, signal, answering, threadNote = false }: { auditBy?: AuditAuthor; signal?: AbortSignal; answering?: string | null; threadNote?: boolean } = {}): Promise<Response> {
    if (!threadNote && parseThreadNote(chatParams.message) && !(await alreadyPosted(conn, engineAgentId, chatParams))) return Response.json({ error: NOT_THE_COWORKERS_NOTE }, { status: 400 })
    const params = { ...chatParams, teamRequests: await offersTeamRequests(conn), ...((await inGeneral(chatParams.sessionId)) ? { general: true } : {}) }
    let res = await chat(conn, engineAgentId, params)
    for (const delay of delays ?? []) {
        if (res.status !== 409 || signal?.aborted || (await refusedAsArchived(res))) break
        discardBody(res)
        await sleep(delay)
        if (signal?.aborted) break
        res = await chat(conn, engineAgentId, params)
    }
    // Every answer to a card goes through here, from the web, the app and the API alike.
    if (res.ok) {
        const source = answering ? await auditSourceOfRequest() : 'chat'
        void emitReplyWebhook({ workspaceId: conn.workspaceId, engineAgentId, engineSessionId: chatParams.sessionId, text: chatParams.message, author: chatParams.author, requestId: answering ?? null, source })
        const by = chatParams.author ? authorOf(chatParams.author) : auditBy
        if (conn.workspaceId && by) recordDecisions(conn.workspaceId, engineAgentId, chatParams.message, by)
    }
    return res
}

// A note reads as the coworker's own words, so nobody types one in its place. Asking again for the answer
// to a note sends it a second time: that one the conversation already holds.
async function alreadyPosted(conn: EngineConnection, engineAgentId: string, { sessionId, message }: ChatParams): Promise<boolean> {
    if (!sessionId) return false
    const history = transformEngineMessages(await getSessionMessages(conn, engineAgentId, sessionId))
    return history.some(held => held.role === 'user' && messageText(held).trim() === message.trim())
}

// A coworker called from a General, which every member shares, opens a thread of its own each time
// (RER-1645). Unreadable, the run goes as from any other conversation.
async function inGeneral(engineSessionId: string | undefined): Promise<boolean> {
    if (!engineSessionId) return false
    const { data, error } = await selectMaybeSingle(createServiceRoleClient(), 'sessions', ['kind'] as const, { engine_session_id: engineSessionId })
    if (error) console.error('[chat] could not read whether the conversation is a General', error)
    return data?.kind === 'general'
}

const authorOf = (author: MessageAuthor): AuditBy => (author.id === ORGANIZATION_AUTHOR_ID ? { kind: 'organization' } : { kind: 'member', userId: author.id })

// One line of the audit log per action a person approved or denied on a coworker's card.
function recordDecisions(workspaceId: number, engineAgentId: string, text: string, by: AuditAuthor) {
    const decisions = parseApprovalDecisions(text)
    if (!decisions) return
    for (const { action, decision } of decisions) {
        void recordAudit(workspaceId, by, { action: decision === 'approved' ? 'actionApproved' : 'actionDenied', target: action, about: { engineAgentId } })
    }
}

// An archived conversation the machine refused: waiting does not free it, only restoring it does.
export async function refusedAsArchived(res: Response): Promise<boolean> {
    if (res.status !== 409) return false
    const body = (await res.clone().json().catch(() => null)) as { code?: string } | null
    return body?.code === SESSION_ARCHIVED
}
