import { needsHuman, threadOriginOf, threadOriginSchema, type Conversation, type SessionStatus, type ThreadOrigin } from '@rerun/contracts'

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

export type ThreadState = 'live' | 'needs' | 'error' | 'done'

export function threadStateOf(status: SessionStatus): ThreadState {
    if (status === 'working') return 'live'
    if (status === 'error') return 'error'
    if (needsHuman(status)) return 'needs'
    return 'done'
}

export type ThreadGroupKey = 'needsYou' | 'working' | 'done'

const GROUP_ORDER: ThreadGroupKey[] = ['needsYou', 'working', 'done']

function groupOf(thread: ThreadItem): ThreadGroupKey {
    const state = threadStateOf(thread.status)
    if (state === 'needs' || state === 'error') return 'needsYou'
    return state === 'live' ? 'working' : 'done'
}

// The Threads sheet: what waits on the person (a question, an approval, a failure), what runs, then
// the rest, in the order they came. Empty groups are left out.
export function threadGroups(threads: readonly ThreadItem[]): { key: ThreadGroupKey; threads: ThreadItem[] }[] {
    return GROUP_ORDER.map(key => ({ key, threads: threads.filter(thread => groupOf(thread) === key) })).filter(group => group.threads.length > 0)
}

export type OriginChoice = ThreadOrigin | 'all'

// `count` is null while the hub still holds threads the list has not read: how many each origin
// started is then unknown.
export type OriginEntry = { origin: ThreadOrigin; count: number | null }

// The origins the list holds, with how many threads each started, in a fixed order.
export function threadOrigins(threads: readonly ThreadItem[]): { origin: ThreadOrigin; count: number }[] {
    return threadOriginSchema.options.map(origin => ({ origin, count: threads.filter(thread => threadOriginOf(thread.source) === origin).length })).filter(entry => entry.count > 0)
}

// What the Threads sheet's filter offers: the origins of the threads when the list holds them all,
// every origin, uncounted, when older ones are left on the hub.
export function originChoices(threads: readonly ThreadItem[], complete: boolean): OriginEntry[] {
    return complete ? threadOrigins(threads) : threadOriginSchema.options.map(origin => ({ origin, count: null }))
}

export const threadsFrom = (threads: readonly ThreadItem[], origin: OriginChoice) => (origin === 'all' ? [...threads] : threads.filter(thread => threadOriginOf(thread.source) === origin))

export const waitingThreadCount = (threads: readonly ThreadItem[]) => threads.filter(thread => groupOf(thread) === 'needsYou').length
