import { actorFromContext, type UserActor } from '@/app/api/_auth/access'
import { personRunIn, personRunParams, type PersonRun } from '@/app/api/_auth/permissions'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { approverOnlyRefusal, refusedForApprover, startPastDepartedApprover } from '@/app/api/_services/approver.service'
import { claimWaitingSession, getExistingSession, recordMessageSent, resolveAgentTarget, updateSessionStatus } from '@/app/api/_services/chat.service'
import { readSessionLastTurns } from '@/app/api/_services/conversation.service'
import type { HistoryMessage } from '@/lib/chat/engine-history'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { ApiError } from '@/lib/api-error'
import { QUEUED_RETRY_DELAYS_MS, refusedAsArchived, startChat } from '@/lib/chat/start-chat'
import { NOT_THE_COWORKERS_NOTE } from '@/lib/chat/thread-note'
import { replyTextOf } from '@/lib/chat/reply-text'
import { refusal } from '@/lib/i18n/action-error'
import { turnRulesFor } from '@/lib/workspace/features.server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ENGINE_SESSION_NOT_FOUND, findPendingHitl, needsHuman, parseHitlReply, pendingApprovals, pendingQuestions, sessionStatusSchema, singleChoiceOptions, type ConversationDecision, type ConversationReply, type ConversationReplyResult, type MessageAuthor, type SessionStatus } from '@rerun/contracts'
import { discardBody } from '@/lib/net/discard-body'

const alreadyAnswered = () => new ApiError(409, refusal('requestAlreadyAnswered'))

// The card's own turn and the answer that followed it: enough to say what the conversation waits on.
const WAITING_REQUEST_TURNS = 2

// The card a conversation's last turns end on, those turns, and the status its row holds.
async function readWaitingRequest(sessionId: string, actor: UserActor): Promise<{ status: SessionStatus | null; pending: ReturnType<typeof findPendingHitl>; messages: HistoryMessage[] }> {
    const [{ data: row }, messages] = await Promise.all([selectMaybeSingle(createServiceRoleClient(), 'sessions', ['status'] as const, { id: sessionId }), readSessionLastTurns(sessionId, WAITING_REQUEST_TURNS, actor)])
    const status = sessionStatusSchema.safeParse(row?.status)
    return { status: status.success ? status.data : null, pending: findPendingHitl(messages), messages }
}

const holdsCall = (messages: HistoryMessage[], toolCallId: string) => messages.some(message => message.parts.some(part => (part as { toolCallId?: unknown }).toolCallId === toolCallId))

// An answer sent from a card the conversation no longer ends on: answered meanwhile from the island,
// the inbox, a phone or by a teammate, while the chat that sends it still showed it. While a run holds
// the conversation, the card it just asked may not be stored yet: only a card already followed by a
// message (a teammate's answer whose run goes on) is refused then.
export async function cardNoLongerWaits(sessionId: string, toolCallId: string, actor: UserActor): Promise<boolean> {
    const { status, pending, messages } = await readWaitingRequest(sessionId, actor)
    if (pending?.toolCallId === toolCallId) return false
    return status !== 'working' || holdsCall(messages, toolCallId)
}

// The decision a row of « Needs you » offers on the card the conversation waits on, as the web's row
// offers it: one approval, or one question that takes one of its options.
export async function readConversationDecision(ctx: WorkspaceContext, sessionId: string): Promise<ConversationDecision> {
    const actor = actorFromContext(ctx)
    await getExistingSession(sessionId, actor)
    const { status, pending } = await readWaitingRequest(sessionId, actor)
    if (!status || !needsHuman(status) || !pending) return null
    if (pending.kind === 'approval') return pendingApprovals(pending.input).length === 1 ? { toolCallId: pending.toolCallId, form: 'decide', choices: [] } : null
    if (pending.kind !== 'question') return null
    const choices = singleChoiceOptions(pendingQuestions(pending.input))
    return choices.length > 0 ? { toolCallId: pending.toolCallId, form: 'choose', choices } : null
}

// Answers a conversation without anyone watching the stream: the run goes on on the engine, which
// keeps it apart from whoever reads it, and the person sees its end in a push or in the app.
export async function replyToConversation(ctx: WorkspaceContext, sessionId: string, reply: ConversationReply): Promise<ConversationReplyResult> {
    return replyAs(actorFromContext(ctx), await messageAuthorOf(ctx), sessionId, reply)
}

// The rights a run takes when they are not the actor's: an answer from someone the actor only stands in
// for (a click on a Telegram button), who keeps the rights of the coworker's Box.
export type ReplyRun = { person: PersonRun; privateSetup: boolean }

async function actorRun(actor: UserActor): Promise<ReplyRun> {
    const [person, { privateSetup }] = await Promise.all([personRunParams(actor), turnRulesFor(actor)])
    return { person, privateSetup }
}

// The same answer from a caller with no browser session: the Chief of Staff answering a card in the
// name of the member it speaks for, whose author says so (`via`).
export async function replyAs(actor: UserActor, author: MessageAuthor, sessionId: string, reply: ConversationReply, run?: ReplyRun): Promise<ConversationReplyResult> {
    const session = await getExistingSession(sessionId, actor)
    if (session.archived) throw new ApiError(409, refusal('conversationArchived'))
    // Without an engine session the engine would open a new conversation instead of answering this one.
    if (!session.engineSessionId) throw new ApiError(404, refusal('conversationNotFound'))
    const toolCallId = reply.toolCallId ?? null

    // A transcript still ending on a card the person closed reads as pending: the status says it is not.
    let pending: ReturnType<typeof findPendingHitl> = null
    let waitingAs: SessionStatus | null = null
    if (toolCallId) {
        const waiting = await readWaitingRequest(session.sessionId, actor)
        waitingAs = waiting.status && needsHuman(waiting.status) ? waiting.status : null
        pending = waitingAs ? waiting.pending : null
        if (pending?.toolCallId !== toolCallId) throw alreadyAnswered()
    }

    const text = replyTextOf(reply, pending)
    if (!text) throw new ApiError(400, refusal('invalidRequest'))

    // Answering a card takes `conversations.answer`, a message of one's own `coworkers.use`.
    const [target, runAs] = await Promise.all([resolveAgentTarget(session.agentId, toolCallId || parseHitlReply(text) ? 'conversations.answer' : 'coworkers.use', actor), run ?? actorRun(actor)])
    const person = personRunIn(runAs.person, target.access)
    const { privateSetup } = runAs
    if (waitingAs && !(await claimWaitingSession(session.sessionId, waitingAs))) throw alreadyAnswered()
    // An answer the engine did not take gives the card back, a 409 included: were it left working
    // with no run behind it, nothing would ever move it again. A run really under way sets it itself.
    const giveBack = async () => {
        if (waitingAs) await updateSessionStatus(session.sessionId, waitingAs)
    }
    const engineSessionId = session.engineSessionId
    const send = () => startChat(target.conn, target.engineAgentId, { sessionId: engineSessionId, message: text, author, ...person, ...(privateSetup ? { privateSetup } : {}) }, QUEUED_RETRY_DELAYS_MS, { answering: pending?.toolCallId })
    const response = await startPastDepartedApprover(target.conn, target.engineAgentId, send).catch(async error => {
        await giveBack()
        throw error
    })
    if (!response.ok) {
        const stillRefused = await refusedForApprover(response)
        const archived = await refusedAsArchived(response)
        const body = await response.text().catch(() => '')
        await giveBack()
        if (archived) throw new ApiError(409, refusal('conversationArchived'))
        if (stillRefused) throw new ApiError(403, await approverOnlyRefusal(stillRefused, target.conn.workspaceId))
        if (response.status === 409) throw toolCallId ? alreadyAnswered() : new ApiError(409, refusal('coworkerStillWorking'))
        if (response.status === 404 && body.includes(ENGINE_SESSION_NOT_FOUND)) throw new ApiError(404, refusal('conversationNotFound'))
        if (response.status === 400 && body.includes(NOT_THE_COWORKERS_NOTE)) throw new ApiError(400, refusal('invalidRequest'))
        throw new ApiError(502, refusal('boxDidNotAnswer'))
    }
    discardBody(response)

    await recordMessageSent(session.sessionId, actor, text)
    return { runId: response.headers.get('x-run-id') }
}
