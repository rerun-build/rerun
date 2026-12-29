import 'server-only'

import { CONVERSATION_BULK_MAX, DAY_MS, isFinishedSessionStatus, mapWithConcurrency, type ConversationTarget, type SessionHistoryEntry } from '@rerun/contracts'

import type { Actor } from '@/app/api/_auth/access'
import type { HistoryOptions, SessionHistoryFilter } from '@/lib/chat/history-filter'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { adoptEngineSession, archiveConversation, deleteConversation, restoreConversation } from './conversation.service'
import { listAgentSessions } from './session-history.service'
import { filedThreads } from './thread-folders.service'

// Not done and no error: the service said no, which for these actions means General. `target` is what
// was asked, for one that failed before it had a conversationId.
export type BulkOutcome = { target: ConversationTarget; conversationId: string; done: true } | { target: ConversationTarget; conversationId: string | null; done: false; error?: unknown }

// `spareWorkingChiefOfStaff`: a conversation of the Chief of Staff still working is left as it is. The
// hub cannot tell which one a turn of the Chief of Staff runs in, and archiving it would cut that turn.
export type BulkOptions = { spareWorkingChiefOfStaff?: boolean }

export const CHIEF_OF_STAFF_STILL_WORKING = 'A conversation of the Chief of Staff still working is left as it is: it may be the one asking. Archive it once it is done.'

// Each conversation is its own call to the machine: a few at a time, so a hundred do not wait in line.
const BULK_CONCURRENCY = 4

const idOf = (target: ConversationTarget, actor?: Actor) => ('conversationId' in target ? target.conversationId : adoptEngineSession(target.agentId, target.sessionId, target.title ?? '', actor))

async function isWorkingChiefOfStaff(conversationId: string): Promise<boolean> {
    const supabase = createServiceRoleClient()
    const { data: session } = await selectMaybeSingle(supabase, 'sessions', ['agent_id', 'status'] as const, { id: conversationId })
    if (session?.status !== 'working') return false
    const { data: agent } = await selectMaybeSingle(supabase, 'agents', ['kind'] as const, { id: session.agent_id })
    return agent?.kind === 'foreman'
}

async function settleMany(targets: ConversationTarget[], act: (conversationId: string, actor?: Actor) => Promise<boolean>, actor?: Actor, { spareWorkingChiefOfStaff = false }: BulkOptions = {}): Promise<BulkOutcome[]> {
    if (targets.length > CONVERSATION_BULK_MAX) throw new Error(`At most ${CONVERSATION_BULK_MAX} conversations at once.`)
    return mapWithConcurrency(targets, BULK_CONCURRENCY, async (target): Promise<BulkOutcome> => {
        let conversationId: string | null = null
        try {
            conversationId = await idOf(target, actor)
            if (spareWorkingChiefOfStaff && (await isWorkingChiefOfStaff(conversationId))) return { target, conversationId, done: false, error: new Error(CHIEF_OF_STAFF_STILL_WORKING) }
            return (await act(conversationId, actor)) ? { target, conversationId, done: true } : { target, conversationId, done: false }
        } catch (error) {
            return { target, conversationId, done: false, error }
        }
    })
}

export const archiveConversations = (targets: ConversationTarget[], actor?: Actor, options?: BulkOptions) => settleMany(targets, archiveConversation, actor, options)
export const restoreConversations = (targets: ConversationTarget[], actor?: Actor) => settleMany(targets, restoreConversation, actor)
export const deleteConversations = (targets: ConversationTarget[], actor?: Actor, options?: BulkOptions) => settleMany(targets, deleteConversation, actor, options)

const FINISHED_PAGE = 200
// Enough for any tidy-up a person asks for, and a bound on the pages read from the machine.
const FINISHED_THREADS_MAX = 1000

/**
 * The finished threads of one place of a coworker with no move for longer than `days`, newest first.
 * Read from the server rather than from the pages the list holds, so "older than a month" means all of them.
 */
export async function listFinishedThreads(agentId: string, filter: SessionHistoryFilter, options: HistoryOptions, days: number, actor?: Actor): Promise<SessionHistoryEntry[]> {
    const found = new Map<string, SessionHistoryEntry>()
    let before: string | null = new Date(Date.now() - days * DAY_MS).toISOString()
    const filed = options?.folder ? await filedThreads(agentId, actor) : undefined
    while (before && found.size < FINISHED_THREADS_MAX) {
        const page = await listAgentSessions(agentId, actor, filter, before, options, FINISHED_PAGE, filed)
        for (const entry of page.entries) if (entry.kind === 'thread' && isFinishedSessionStatus(entry.status)) found.set(entry.engineSessionId, entry)
        // The cursor is inclusive: a page of threads that all moved at the same instant would come back forever.
        before = page.before === before ? null : page.before
    }
    return [...found.values()].slice(0, FINISHED_THREADS_MAX)
}
