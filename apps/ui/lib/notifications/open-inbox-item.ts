'use client'

import { FOREMAN_AGENT_ID, isScheduledSource } from '@rerun/contracts'

import type { InboxItem } from '@/hooks/useInboxItems'
import type { SessionStatus } from '@/lib/board/types'
import type { UnseenRun } from '@/lib/notifications/unseen-runs'
import { useBoardStore } from '@/stores/board.store'
import { useForemanStore } from '@/stores/foreman.store'
import type { WaitingMention } from '@/lib/notifications/mention'
import { useMentionsStore } from '@/stores/mentions.store'
import { useSystemMessagesStore } from '@/stores/system-messages.store'
import { useUnseenRunsStore } from '@/stores/unseen-runs.store'
import { createClient } from '@/supabase/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// Opens the conversation an inbox row stands for, on the coworker's chat. The conversation opened marks
// itself read; the other runs of the same task go with it.
export function openInboxItem(item: Pick<InboxItem, 'id' | 'agentId' | 'latestSessionId' | 'sessionIds' | 'mention' | 'systemMessage'>): void {
    if (item.systemMessage) return useSystemMessagesStore.getState().open(item.systemMessage)
    if (item.mention) return openMention(item.mention)
    if (item.sessionIds) void useUnseenRunsStore.getState().markSeen(item.sessionIds)
    if (item.agentId === FOREMAN_AGENT_ID) return openForemanConversation(item.latestSessionId ?? item.id)
    const board = useBoardStore.getState()
    board.focusAgentOnBoard(item.agentId, 'chat')
    board.setPendingOpenSession({ agentId: item.agentId, sessionId: item.latestSessionId ?? item.id, runId: null })
}

// A coworker clicked while it shows a number: the newest conversation that number counts, to open as a
// tab. A run nobody started by hand (a routine, a webhook) never becomes a tab this way: the coworker
// shows General instead, where its runs are listed, and those runs count as read. `api` is a person
// writing from Slack, MCP or the Chief of Staff, so its conversation opens.
export function openFromNumber(agentId: string, runs: readonly UnseenRun[], showGeneral: () => void): UnseenRun | null {
    const own = runs.filter(run => run.agent_id === agentId)
    const newest = own[0]
    if (!newest || !isScheduledSource(newest.source)) return newest ?? null
    void useUnseenRunsStore.getState().markSeen(own.filter(run => isScheduledSource(run.source)).map(run => run.session_id))
    showGeneral()
    return null
}

type ReadableItem = Pick<InboxItem, 'id' | 'sessionIds' | 'mention' | 'systemMessage'>

// A finished run is marked seen with the other runs of its task; a request is put aside, as « Mark as read » of the inbox does.
export function markInboxItemRead(item: ReadableItem): void {
    markInboxItemsRead([item])
}

// `statuses` keeps a conversation that moved to another status since the list was drawn: only the ones still in them are put aside.
export function markInboxItemsRead(items: readonly ReadableItem[], statuses?: ReadonlySet<SessionStatus>): void {
    const conversations = items.filter(item => !item.sessionIds && !item.mention && !item.systemMessage).map(item => item.id)
    const mentions = items.flatMap(item => (item.mention ? [item.mention.id] : []))
    const messages = items.flatMap(item => (item.systemMessage ? [item.systemMessage.id] : []))
    const runs = items.flatMap(item => (item.mention ? [] : (item.sessionIds ?? [])))
    if (conversations.length > 0) useBoardStore.getState().markSessionsHandled(conversations, statuses)
    if (mentions.length > 0) useMentionsStore.getState().markRead(mentions)
    if (messages.length > 0) useSystemMessagesStore.getState().markRead(messages)
    if (runs.length > 0) void useUnseenRunsStore.getState().markSeen(runs)
}

// The Chief of Staff has no tile on the board: its conversation opens in its column.
export function openForemanConversation(sessionId: string): void {
    const store = useForemanStore.getState()
    if (!store.open) store.toggle()
    void showForemanConversation(sessionId)
}

// General is no thread: opened as one before the column learnt its id, it would take a second tab beside
// its own. A row that cannot be read opens as a thread, as it always did.
export async function showForemanConversation(sessionId: string): Promise<void> {
    const store = useForemanStore.getState()
    store.setTab('assistant')
    if (sessionId === store.generalId || (await isForemanGeneral(sessionId))) return store.showGeneral()
    store.openThread(sessionId)
}

async function isForemanGeneral(sessionId: string): Promise<boolean> {
    const { data } = await selectMaybeSingle(createClient(), 'sessions', ['kind'] as const, { id: sessionId })
    return data?.kind === 'general'
}

// A teammate's mention opens their conversation on the message they wrote, and leaves the inbox.
export function openMention(mention: Pick<WaitingMention, 'id' | 'agentId' | 'conversationId' | 'messageId'>): void {
    useMentionsStore.getState().markRead([mention.id])
    const board = useBoardStore.getState()
    board.focusAgentOnBoard(mention.agentId, 'chat')
    board.setPendingOpenSession({ agentId: mention.agentId, sessionId: mention.conversationId, runId: null, messageId: mention.messageId ?? undefined })
}
