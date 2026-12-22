import { isChiefOfStaffRecap, MENTION_ROW_PREFIX, waitsOnYou, type AgentStatus, type InboxItem, type InboxMention, type InboxStatus } from '@rerun/contracts'

// A row of the inbox: what the hub's inbox lists, or a teammate's `@`, read beside it. A mention's row
// marks itself read by its own id, which the hub tells from a conversation's.
export type InboxRowItem = InboxItem | (Omit<InboxItem, 'status'> & { status: 'mentioned'; mention: InboxMention })

export function mentionRowOf(mention: InboxMention): InboxRowItem {
    const id = `${MENTION_ROW_PREFIX}${mention.id}`
    return { id, sessionId: mention.conversationId, sessionIds: [id], agentId: mention.agentId, agentName: mention.agentName, status: 'mentioned', title: mention.authorName, message: mention.message, updatedAt: mention.createdAt, count: 1, mention }
}

// The finished conversations each coworker left unopened, the « Done N » of its row: one per conversation,
// as the web's list counts its unseen runs.
export function unseenDoneByAgent(items: readonly InboxRowItem[]): ReadonlyMap<string, number> {
    const counts = new Map<string, number>()
    for (const item of items) if (item.status === 'done') counts.set(item.agentId, (counts.get(item.agentId) ?? 0) + item.sessionIds.length)
    return counts
}

const newestFirst = (a: InboxRowItem, b: InboxRowItem) => b.updatedAt.localeCompare(a.updatedAt)

// A row answered from the list leaves at once; keyed on its date too, so the same conversation asking again comes back.
export const settledKeyOf = (item: InboxRowItem) => `${item.id}@${item.updatedAt}`

// What « Needs you » lists, newest first. Finished runs and heads-ups stay on the coworker's row and in its conversation.
export function waitingRows(items: readonly InboxRowItem[]): InboxRowItem[] {
    return items.filter(item => waitsOnYou(item.status)).sort(newestFirst)
}

// The newest thing the Chief of Staff has to tell on its own: the card pinned on top of « Needs you ».
export function recapRowOf(items: readonly InboxRowItem[]): InboxRowItem | null {
    return items.filter(isChiefOfStaffRecap).sort(newestFirst)[0] ?? null
}

// What the bell and the app icon count: every run a row of « Needs you » stands for, as the web's tab
// title does, and the Chief of Staff's card as one.
export function inboxCount(items: readonly InboxRowItem[]): number {
    return items.filter(item => waitsOnYou(item.status)).reduce((sum, item) => sum + item.count, 0) + (recapRowOf(items) ? 1 : 0)
}

export function badgeLabel(count: number): string {
    return count > 99 ? '99+' : String(count)
}

export function moodOfInbox(status: InboxStatus | 'mentioned'): AgentStatus {
    if (status === 'error') return 'error'
    if (status === 'done') return 'idle'
    return 'waiting_human'
}
