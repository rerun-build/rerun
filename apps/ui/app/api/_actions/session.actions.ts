'use server'

import { z } from 'zod'

import { CONVERSATION_BULK_MAX, conversationTargetSchema, FOREMAN_AGENT_ID, reportBestEffortFailure, THREAD_PAGE_SIZE, type ActiveRun, type SessionHistoryEntry, type SessionHistoryPage, type ThreadPage, type ThreadPlaces, type ForkedThread, type ConversationTarget, conversationPinInputSchema, type ConversationPinInput } from '@rerun/contracts'
import { assertSessionInWorkspace } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { clearSessionAlert, findIdleSessions, findSessionActiveRun, findSessionRunState, runHeldSessionMessage } from '@/app/api/_services/chat.service'
import { ApiError } from '@/lib/api-error'
import { cancelRunAction } from '@/app/api/_actions/agent.actions'
import { failure, failureOf, type ActionFailure, type ErrorCode } from '@/lib/i18n/action-error'
import { historyCursorSchema, historyOptionsSchema, sessionHistoryFilterSchema, type HistoryOptions, type SessionHistoryFilter } from '@/lib/chat/history-filter'
import type { PendingRequestPeek } from '@/lib/chat/pending-request-peek'
import { copyToShippedForemanRow, readForemanPendingRequest } from '@/lib/foreman/conversation'
import { listSessionsOfPlace, listThreadPlaces } from '@/app/api/_services/thread-folders.service'
import { adoptEngineSession, archiveConversation, cancelSessionRuns, conversationsDeletable, conversationTakesMessageEdits, deleteConversation, deleteConversationMessage, finalizeSession, generalMessageCount, resetGeneral, restoreConversation, searchWorkspaceConversations, type ConversationHit } from '@/app/api/_services/conversation.service'
import { readPendingRequest } from '@/app/api/_services/pending-request.service'
import { setConversationPin } from '@/app/api/_services/conversation-pins.service'
import { renameSession } from '@/app/api/_services/conversation-rename.service'
import { listArchivedAgentSessions } from '@/app/api/_services/session-history.service'
import { archiveConversations, deleteConversations, listFinishedThreads, restoreConversations, type BulkOutcome } from '@/app/api/_services/conversation-bulk.service'
import { listAgentThreads } from '@/app/api/_services/general-threads.service'
import { forkConversationMessage } from '@/app/api/_services/conversation-fork.service'

export async function finalizeSessionAction(sessionId: string, status: 'idle' | 'error', options?: { onlyWhileWorking?: boolean }): Promise<void> {
    await finalizeSession(sessionId, status, options).catch(err => reportBestEffortFailure(err, 'session not finalized', { sessionId }))
}

export async function acknowledgeSessionAlertAction(sessionId: string): Promise<void> {
    await assertSessionInWorkspace(sessionId)
    if (await clearSessionAlert(sessionId)) await copyToShippedForemanRow(sessionId)
}

// `ran` is false when there was nothing left to run: another member ran it or marked it read first.
export async function runHeldMessageAction(sessionId: string): Promise<{ ok: true; ran: boolean; runId: string | null } | ActionFailure> {
    try {
        const runId = await runHeldSessionMessage(sessionId)
        return { ok: true, ran: runId !== null, runId }
    } catch (err) {
        if (err instanceof ApiError && err.code) return failure(err.code)
        return failureOf(err)
    }
}

export async function listAgentSessionsAction(agentId: string, filter: SessionHistoryFilter = 'all', before?: string, options?: HistoryOptions): Promise<SessionHistoryPage> {
    return listSessionsOfPlace(agentId, undefined, sessionHistoryFilterSchema.parse(filter), historyCursorSchema.parse(before), historyOptionsSchema.parse(options), THREAD_PAGE_SIZE)
}

// Null when the read failed: the places then show without their counts. The list files threads in
// folders, so a filed thread is left out of its place.
export async function listAgentThreadPlacesAction(agentId: string): Promise<ThreadPlaces | null> {
    return listThreadPlaces(agentId, undefined, true).catch(err => {
        reportBestEffortFailure(err, 'thread places not read', { agentId })
        return null
    })
}

// Null when the read failed: the threads General holds stay, and a page asked by scrolling can be retried.
export async function listAgentThreadsAction(agentId: string, before?: string): Promise<ThreadPage | null> {
    return listAgentThreads(agentId, undefined, historyCursorSchema.parse(before)).catch(() => null)
}

export async function searchConversationsAction(query: string, agentId?: string): Promise<ConversationHit[]> {
    try {
        return await searchWorkspaceConversations(await requireWorkspaceContext(), query, agentId)
    } catch {
        return []
    }
}

export async function adoptEngineSessionAction(agentId: string, engineSessionId: string, title: string): Promise<string> {
    return adoptEngineSession(agentId, engineSessionId, title)
}

export async function listArchivedAgentSessionsAction(agentId: string): Promise<{ entries: SessionHistoryEntry[]; total: number }> {
    return listArchivedAgentSessions(agentId).catch(() => ({ entries: [], total: 0 }))
}

export type ThreadActionResult = { ok: true } | ActionFailure

// False from the service is `refused`: by default General, which is never archived nor deleted.
async function threadAction(act: () => Promise<boolean>, refused: ErrorCode = 'conversationNotArchivable'): Promise<ThreadActionResult> {
    try {
        return (await act()) ? { ok: true } : failure(refused)
    } catch (err) {
        if (err instanceof ApiError && err.code) return failure(err.code)
        return failureOf(err)
    }
}

// Whether the machine of the workspace can delete a whole conversation, for the Delete of the lists.
export async function conversationsDeletableAction(): Promise<boolean> {
    const ctx = await requireWorkspaceContext()
    return conversationsDeletable(ctx.workspace.id)
}

export async function archiveConversationAction(sessionId: string): Promise<ThreadActionResult> {
    return threadAction(() => archiveConversation(sessionId))
}

export async function restoreConversationAction(sessionId: string): Promise<ThreadActionResult> {
    return threadAction(() => restoreConversation(sessionId))
}

export async function deleteConversationAction(sessionId: string): Promise<ThreadActionResult> {
    return threadAction(() => deleteConversation(sessionId))
}

export async function setConversationPinAction(input: ConversationPinInput): Promise<{ ok: true; pins: string[] } | ActionFailure> {
    const parsed = conversationPinInputSchema.safeParse(input)
    if (!parsed.success) return failure('setConversationPinFailed')
    try {
        const ctx = await requireWorkspaceContext()
        return { ok: true, pins: await setConversationPin(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }, parsed.data) }
    } catch (err) {
        return failureOf(err, 'setConversationPinFailed')
    }
}

const conversationTargetsSchema = z.array(conversationTargetSchema).max(CONVERSATION_BULK_MAX)

// One per thread, in the order given: the row the thread now has, or why it stayed where it was.
export type BulkThreadOutcome = { ok: true; conversationId: string } | (ActionFailure & { conversationId: string | null })

function bulkResultOf(outcome: BulkOutcome): BulkThreadOutcome {
    if (outcome.done) return { ok: true, conversationId: outcome.conversationId }
    const { conversationId, error } = outcome
    if (error === undefined) return { ...failure('conversationNotArchivable'), conversationId }
    if (error instanceof ApiError && error.code) return { ...failure(error.code), conversationId }
    return { ...failureOf(error), conversationId }
}

const settleBulk = async (targets: ConversationTarget[], act: (targets: ConversationTarget[]) => Promise<BulkOutcome[]>) => (await act(conversationTargetsSchema.parse(targets))).map(bulkResultOf)

export async function archiveConversationsAction(targets: ConversationTarget[]): Promise<BulkThreadOutcome[]> {
    return settleBulk(targets, archiveConversations)
}

export async function restoreConversationsAction(targets: ConversationTarget[]): Promise<BulkThreadOutcome[]> {
    return settleBulk(targets, restoreConversations)
}

export async function deleteConversationsAction(targets: ConversationTarget[]): Promise<BulkThreadOutcome[]> {
    return settleBulk(targets, deleteConversations)
}

// The finished threads of a place with no move for `days`, however far back: what « Select older than » ticks.
export async function listFinishedThreadsAction(agentId: string, filter: SessionHistoryFilter, options: HistoryOptions | undefined, days: number): Promise<SessionHistoryEntry[]> {
    return listFinishedThreads(agentId, sessionHistoryFilterSchema.parse(filter), historyOptionsSchema.parse(options) ?? {}, z.number().int().min(1).max(3650).parse(days))
}

export async function resetGeneralAction(sessionId: string): Promise<ThreadActionResult> {
    return threadAction(() => resetGeneral(sessionId), 'generalNotResettable')
}

// Null when the machine cannot count: the reset dialog then says what goes without a number.
export async function generalMessageCountAction(sessionId: string): Promise<number | null> {
    return generalMessageCount(sessionId)
}

export async function renameSessionAction(sessionId: string, title: string): Promise<boolean> {
    return renameSession(sessionId, title).catch(() => false)
}

// Null when the conversation cannot be read: the inbox then only offers to open it.
export async function peekPendingRequestAction(sessionId: string): Promise<PendingRequestPeek | null> {
    return readPendingRequest(sessionId).catch(() => null)
}

const peekTargetSchema = z.object({ agentId: z.string().min(1), sessionId: z.string().min(1) })
const peekTargetsSchema = z.array(peekTargetSchema).max(CONVERSATION_BULK_MAX)

export type PeekTarget = z.infer<typeof peekTargetSchema>

// Every row of « Needs you » in one call: Next runs a client's actions one after the other, so a read
// per row would queue the buttons row after row, and an answer behind them. Null for a row that cannot be read.
export async function peekPendingRequestsAction(targets: PeekTarget[]): Promise<Record<string, PendingRequestPeek | null>> {
    const parsed = peekTargetsSchema.safeParse(targets)
    if (!parsed.success) return {}
    const foremanCtx = parsed.data.some(target => target.agentId === FOREMAN_AGENT_ID) ? await requireWorkspaceContext().catch(() => null) : null
    const read = async ({ agentId, sessionId }: PeekTarget) => {
        if (agentId !== FOREMAN_AGENT_ID) return readPendingRequest(sessionId)
        return foremanCtx ? readForemanPendingRequest(foremanCtx, sessionId) : null
    }
    const peeks = await Promise.all(parsed.data.map(target => read(target).catch(() => null)))
    return Object.fromEntries(parsed.data.map(({ sessionId }, index) => [sessionId, peeks[index]]))
}

// Sessions among these the engine confirms are no longer running, for the board's zombie sweep.
export async function findIdleSessionsAction(sessionIds: string[]): Promise<string[]> {
    return findIdleSessions(sessionIds).catch(() => [])
}

// Run currently in flight on a session, so a conversation opened from the history can attach to
// its stream instead of watching a loader spin. The engine is the only source of truth here: a
// run started by a schedule or a trigger has no run id anywhere in Supabase.
export async function fetchSessionActiveRun(sessionId: string): Promise<string | null> {
    return findSessionActiveRun(sessionId)
}

export async function fetchSessionRunState(sessionId: string): Promise<ActiveRun> {
    return findSessionRunState(sessionId)
}

// False when a run of the conversation was not confirmed stopped: it may still be running. The run the
// tab holds rides in the same call, because a browser runs its server actions one after the other.
export async function cancelSessionRunsAction(sessionId: string, run?: { agentId: string; runId: string }): Promise<boolean> {
    const [sessionStopped, runStopped] = await Promise.all([
        cancelSessionRuns(sessionId)
            .then(leftGoing => leftGoing.length === 0)
            .catch(() => false),
        run ? cancelRunAction(run.agentId, run.runId) : true,
    ])
    return sessionStopped && runStopped
}

export async function deleteConversationMessageAction(sessionId: string, messageId: string): Promise<{ ok: true; deletedIds: string[] } | ActionFailure> {
    try {
        return { ok: true, deletedIds: await deleteConversationMessage(sessionId, messageId) }
    } catch (err) {
        if (err instanceof ApiError && err.code) return failure(err.code)
        return failureOf(err)
    }
}

export async function forkConversationMessageAction(sessionId: string, messageId: string): Promise<({ ok: true } & ForkedThread) | ActionFailure> {
    try {
        return { ok: true, ...(await forkConversationMessage(sessionId, messageId)) }
    } catch (err) {
        if (err instanceof ApiError && err.code) return failure(err.code)
        return failureOf(err)
    }
}

// Null when the machine could not be asked: the send then goes, and the hub refuses it if it must.
export async function messageEditsAvailableAction(sessionId: string): Promise<boolean | null> {
    return conversationTakesMessageEdits(sessionId).catch(() => null)
}
