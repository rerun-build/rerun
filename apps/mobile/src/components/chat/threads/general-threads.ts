import type { Conversation } from '@rerun/contracts'

export type ThreadItem = Pick<Conversation, 'title' | 'status' | 'source' | 'automationName' | 'outcome' | 'originAgentName'> & { id: string; createdAt: string; firstMessage?: string | null }

// General opens on its newest threads, as many as the web reads in a page (`THREAD_PAGE_SIZE`); the
// older ones are read as the person scrolls up to them.
export const GENERAL_THREAD_PAGE = 30

/**
 * The threads General hangs between its messages, as the web lists them: the coworker's
 * conversations other than General that the hub keeps a row of. One another coworker opened on the
 * Box and nobody adopted yet has no id and stays in the Threads menu only.
 */
export function generalThreadsOf(conversations: readonly Conversation[]): ThreadItem[] {
    return conversations
        .flatMap(conversation =>
            conversation.kind === 'thread' && conversation.id && conversation.createdAt
                ? [{ id: conversation.id, title: conversation.title, status: conversation.status, source: conversation.source, automationName: conversation.automationName, outcome: conversation.outcome, originAgentName: conversation.originAgentName, createdAt: conversation.createdAt, firstMessage: conversation.firstMessage }]
                : []
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

// The threads read further back, below the newest ones the list holds, never twice.
export function withOlderThreads(held: readonly ThreadItem[], older: readonly ThreadItem[]): ThreadItem[] {
    const known = new Set(held.map(thread => thread.id))
    return [...held, ...older.filter(thread => !known.has(thread.id))]
}
