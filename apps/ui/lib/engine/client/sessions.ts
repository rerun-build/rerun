import { MESSAGE_NOT_FOUND, messageReactionsSchema, sideQuestionErrorOf, type MessageReaction, sideQuestionReplySchema, type BrainReaderPerson, type ForemanBrief, type MessageAuthor, type ReasoningEffort, type SideQuestionError, type SideQuestionRequest, type VoiceCall } from '@rerun/contracts'

import { pageOfMessages, type EngineMessagePage, type MessagePageQuery } from '../message-page'
import { engineDeletedMessagesSchema, engineForkedConversationSchema, engineMessagesListSchema, engineSessionSchema, engineSessionsListSchema, type EngineConnection, type EngineForkedConversation, type EngineMessage, type EngineSession, type SessionSource } from '../types'
import { supportsMessagePaging, withEffortForEngine } from './capabilities'
import { EngineRequestError, jsonObjectOf } from './errors'
import { buildHeaders, CHAT_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, fetchEngine, refusedRequest, request } from './http'

export async function listSessions(conn: EngineConnection, agentId: string): Promise<EngineSession[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/sessions`, { method: 'GET' }, d => engineSessionsListSchema.parse(d).sessions)
}

// Null when the session does not exist, and when the engine predates this route: the caller falls
// back to the full listing then.
export async function getSession(conn: EngineConnection, agentId: string, sessionId: string): Promise<EngineSession | null> {
    const res = await fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS) })
    if (res.status === 404) return null
    if (!res.ok) throw await refusedRequest(res, 'GET', `/agents/${agentId}/sessions/${sessionId}`, { quoteBody: false })
    return engineSessionSchema.parse(await res.json())
}

// A long conversation read whole from a busy machine takes a while; a machine that stopped answering
// must not hold the request for the minutes the network stack waits on its own.
const TRANSCRIPT_TIMEOUT_MS = 60_000

export async function getSessionMessages(conn: EngineConnection, agentId: string, sessionId: string): Promise<EngineMessage[]> {
    const res = await fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/messages`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS) })
    if (!res.ok) return []
    return engineMessagesListSchema.parse(await res.json()).messages
}

// A page of a conversation. An engine that predates paging answers the whole of it, which is cut here
// the same way: the caller gets the same page either way. Null when `before` or `from` is gone; any
// other refusal throws, so a failed read is never taken for a conversation with nothing in it.
export async function getSessionMessagePage(conn: EngineConnection, agentId: string, sessionId: string, query: MessagePageQuery): Promise<EngineMessagePage | null> {
    if (!(await supportsMessagePaging(conn))) return pageOfMessages(await getSessionMessages(conn, agentId, sessionId), query)
    const params = new URLSearchParams('from' in query ? { from: query.from } : { turns: String(query.turns), ...(query.before && { before: query.before }) })
    const path = `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/messages?${params}`
    const res = await fetchEngine(`${conn.baseUrl}${path}`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(TRANSCRIPT_TIMEOUT_MS) })
    if (!res.ok) {
        const body = await res.text().catch(() => '')
        if (res.status === 404 && body.includes(`"${MESSAGE_NOT_FOUND}"`)) return null
        throw new EngineRequestError(`rerun-engine GET ${path} failed: ${res.status} ${body}`, res.status, { method: 'GET', path, body: jsonObjectOf(body) })
    }
    const page = engineMessagesListSchema.parse(await res.json())
    return { messages: page.messages, olderCursor: page.olderCursor ?? null, ...(page.reactions && { reactions: page.reactions }) }
}

// The ids of the rows that went: a reply takes its tool calls and their results with it.
export async function deleteSessionMessage(conn: EngineConnection, agentId: string, sessionId: string, messageId: string): Promise<string[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}`, { method: 'DELETE' }, d => engineDeletedMessagesSchema.parse(d).deletedIds)
}

// A new session of the coworker, opening on `origin` (the conversation as the hub names it) and a
// copy of the message. The session it comes from is left as it is.
export async function forkSessionMessage(conn: EngineConnection, agentId: string, sessionId: string, messageId: string, origin: { thread: string; title: string }): Promise<EngineForkedConversation> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/fork`, { method: 'POST', body: JSON.stringify(origin) }, d => engineForkedConversationSchema.parse(d))
}

// A member's emoji on a message, set or taken back: every reaction the message holds after it.
export async function setSessionMessageReaction(conn: EngineConnection, agentId: string, sessionId: string, messageId: string, reaction: { memberId: string; emoji: string; reacted: boolean }): Promise<MessageReaction[]> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/messages/${encodeURIComponent(messageId)}/reactions`, { method: 'PUT', body: JSON.stringify(reaction) }, d => messageReactionsSchema.parse(d).reactions)
}

// An archived session refuses every run until it is restored; archiving stops the one in flight.
export async function setSessionArchived(conn: EngineConnection, agentId: string, sessionId: string, archived: boolean): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}`, { method: 'PATCH', body: JSON.stringify({ archived }) }, () => undefined)
}

export async function deleteSession(conn: EngineConnection, agentId: string, sessionId: string): Promise<void> {
    await request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' }, () => undefined)
}

// Chat is an SSE stream in the AI SDK UI message stream protocol. Returns the raw fetch Response so
// the caller can read the `x-session-id` header and pipe the body straight through to the browser.
// `teamRequests` comes from `offersTeamRequests` on the server: this module also lands in the browser
// bundle, so it cannot read a workspace's brand itself.
export async function chat(conn: EngineConnection, agentId: string, params: { sessionId?: string; message: string; connectionId?: string; model?: string; effort?: ReasoningEffort | null; source?: SessionSource; foreman?: ForemanBrief; author?: MessageAuthor; install?: boolean; userLanguage?: string; callableAgentIds?: string[]; permissions?: string[]; brainReader?: BrainReaderPerson; hubToken?: string; teamRequests?: boolean; healthCard?: boolean; replaceFrom?: string; privateSetup?: boolean; call?: VoiceCall; general?: boolean }): Promise<Response> {
    return fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/chat`, {
        method: 'POST',
        headers: buildHeaders(conn),
        body: JSON.stringify(await withEffortForEngine(conn, params)),
        signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    })
}

// A slow model reading a long conversation still answers well within it; the engine gives up at three minutes.
const SIDE_QUESTION_TIMEOUT_MS = 4 * 60 * 1000

export type SideQuestionResult = { answer: string } | { error: SideQuestionError; status: number }

export async function askSideQuestion(conn: EngineConnection, agentId: string, body: SideQuestionRequest): Promise<SideQuestionResult> {
    const res = await fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/side-question`, {
        method: 'POST',
        headers: buildHeaders(conn),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SIDE_QUESTION_TIMEOUT_MS),
    })
    const data = (await res.json().catch(() => null)) as { code?: unknown } | null
    if (res.ok) return sideQuestionReplySchema.parse(data)
    return { error: sideQuestionErrorOf(data?.code), status: res.status }
}

// Re-attaches to an in-progress run's stream by run id. The engine replays what
// it has buffered so far and tails the live remainder; returns 204 when the run
// is finished or its buffer has been evicted.
export async function reconnectRun(conn: EngineConnection, agentId: string, runId: string): Promise<Response> {
    return fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/runs/${encodeURIComponent(runId)}/stream`, {
        method: 'GET',
        headers: buildHeaders(conn),
        signal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
    })
}

// Lets go of the CLI a voice call kept open on the engine. An engine that predates calls answers 404:
// it kept nothing open.
export async function endCall(conn: EngineConnection, agentId: string, callId: string): Promise<boolean> {
    const res = await fetchEngine(`${conn.baseUrl}/agents/${encodeURIComponent(agentId)}/call/end`, { method: 'POST', headers: buildHeaders(conn), body: JSON.stringify({ callId }), signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS) })
    if (!res.ok) return false
    return ((await res.json().catch(() => ({}))) as { closed?: boolean }).closed === true
}
