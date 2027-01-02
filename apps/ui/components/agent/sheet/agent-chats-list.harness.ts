import { act, createElement, type ReactNode, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { vi } from 'vitest'
import type { SessionHistoryEntry, SessionHistoryPage, ThreadFolder, ThreadPlaces } from '@rerun/contracts'
import type { HistoryOptions } from '@/lib/chat/history-filter'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

// Next runs the server actions a page calls one after the other: `serveActionsOneByOne` does the same here. What
// goes out through the hub's own routes answers on its own.
const actionQueue = vi.hoisted(() => ({ enabled: false, throughHub: false, last: Promise.resolve() as Promise<unknown> }))
const serverAction = vi.hoisted(() => <A extends unknown[], R>(run: (...args: A) => Promise<R>) => (...args: A): Promise<R> => {
    if (!actionQueue.enabled || actionQueue.throughHub) return run(...args)
    const turn = actionQueue.last.then(() => run(...args))
    actionQueue.last = turn.catch(() => null)
    return turn
})
const throughHub = vi.hoisted(() => <T>(run: () => T): T => {
    actionQueue.throughHub = true
    try {
        return run()
    } finally {
        actionQueue.throughHub = false
    }
})
vi.mock('@/lib/reads/read-from-hub', async () => {
    const { parseHubRead } = await import('@/app/api/reads/reads')
    const { AppError } = await import('@/lib/i18n/action-error')
    const { HubReadError } = await import('@/lib/reads/read-error')
    return {
        readFromHub: async (name: string, ...args: unknown[]) => {
            const read = parseHubRead(JSON.parse(JSON.stringify({ name, args })))
            if (!read) throw new Error(`Unknown hub read ${name}`)
            return throughHub(read.run).catch((err: unknown) => {
                throw new HubReadError(name, err instanceof AppError ? err.code : 'generic')
            })
        },
    }
})
vi.mock('@/lib/boot/read-boot-part', async () => {
    const { parseBootPart, readPart } = await import('@/app/api/bootstrap/parts')
    const read = async (key: string) => {
        const part = parseBootPart(key)
        if (!part) throw new Error(`Unknown boot part ${key}`)
        return throughHub(() => readPart(part))
    }
    return { readBootPart: (part: string) => read(part), readBootPartFor: (part: string, id: string) => read(`${part}:${id}`) }
})

const listAgentSessionsAction = vi.hoisted(() => vi.fn<(agentId: string, filter?: string, before?: string, options?: HistoryOptions) => Promise<SessionHistoryPage>>())
const places = vi.hoisted(() => ({ current: null as ThreadPlaces | null }))
const listAgentThreadPlacesAction = vi.hoisted(() => vi.fn<() => Promise<ThreadPlaces | null>>())
const listThreadFoldersAction = vi.hoisted(() => vi.fn<() => Promise<{ folders: ThreadFolder[]; available: boolean }>>())
const attention = vi.hoisted(() => ({ current: [] as { id: string; title: string; status: string }[] }))
const archiveConversationAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })))
const restoreConversationAction = vi.hoisted(() => vi.fn(async () => ({ ok: true as const })))
const listArchivedAgentSessionsAction = vi.hoisted(() => vi.fn(async () => ({ entries: [] as SessionHistoryEntry[], total: 0 })))
const adoptEngineSessionAction = vi.hoisted(() => vi.fn<(agentId: string, engineSessionId: string, title: string) => Promise<string>>())
type BulkTarget = { conversationId: string } | { agentId: string; sessionId: string; title?: string }
type BulkOutcome = { ok: true; conversationId: string } | { ok: false; error: string; code?: string; conversationId: string | null }
const settleAll = async (targets: BulkTarget[]): Promise<BulkOutcome[]> => targets.map(target => ({ ok: true, conversationId: 'conversationId' in target ? target.conversationId : `adopted-${target.sessionId}` }))
const archiveConversationsAction = vi.hoisted(() => vi.fn<(targets: BulkTarget[]) => Promise<BulkOutcome[]>>())
const restoreConversationsAction = vi.hoisted(() => vi.fn<(targets: BulkTarget[]) => Promise<BulkOutcome[]>>())
const deleteConversationsAction = vi.hoisted(() => vi.fn<(targets: BulkTarget[]) => Promise<BulkOutcome[]>>())
const listFinishedThreadsAction = vi.hoisted(() => vi.fn(async () => [] as SessionHistoryEntry[]))
const toastError = vi.hoisted(() => vi.fn())
const folderBook = vi.hoisted(() => ({ current: { folders: [] as ThreadFolder[], available: false } }))
const fileThreadAction = vi.hoisted(() => vi.fn<(agentId: string, threadId: string, folderId: string | null) => Promise<{ ok: true } | { ok: false; error: string }>>(async () => ({ ok: true })))
const createThreadFolderAction = vi.hoisted(() => vi.fn<(agentId: string, name: string, parentId: string | null) => Promise<{ ok: true; folder: ThreadFolder }>>())
vi.mock('@/app/api/_actions/thread-folders.actions', () => ({
    listThreadFoldersAction: serverAction(listThreadFoldersAction),
    createThreadFolderAction,
    renameThreadFolderAction: vi.fn(async () => ({ ok: true })),
    deleteThreadFolderAction: vi.fn(async () => ({ ok: true })),
    fileThreadAction,
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/app/api/_actions/session.actions', () => ({ listAgentSessionsAction: serverAction(listAgentSessionsAction), listAgentThreadPlacesAction: serverAction(listAgentThreadPlacesAction), adoptEngineSessionAction, listArchivedAgentSessionsAction: serverAction(listArchivedAgentSessionsAction), archiveConversationAction, restoreConversationAction, deleteConversationAction: vi.fn(), conversationsDeletableAction: vi.fn(async () => true), archiveConversationsAction, restoreConversationsAction, deleteConversationsAction, listFinishedThreadsAction }))
const markUnread = vi.hoisted(() => vi.fn<(sessionId: string) => Promise<boolean>>())
const unseen = vi.hoisted(() => ({ runs: [] as { session_id: string; agent_id: string }[], prefs: {} as unknown }))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: (select: (state: unknown) => unknown) => select({ runs: unseen.runs, marked: null, markSeen: vi.fn(), markUnread }) }))
vi.mock('@/hooks/useNotificationPrefs', async () => {
    const { normalizeNotificationPrefs } = await import('@rerun/contracts')
    return { useNotificationPrefs: () => ({ prefs: normalizeNotificationPrefs(unseen.prefs) }) }
})
vi.mock('@/hooks/useAttentionSessions', () => ({ useAttentionSessions: () => attention.current }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: unknown) => unknown) => select({ sessions: [], setSessionStatus: vi.fn(), markSessionsHandled: vi.fn() }) }))
// Clicking what a confirmation wraps confirms it at once.
vi.mock('@/components/dialogs/ConfirmDialog', () => ({ ConfirmDialog: ({ children, onConfirm }: { children?: ReactNode; onConfirm: () => void }) => (children ? createElement('div', { onClick: onConfirm }, children) : null) }))
// NumberFlow draws through a custom element happy-dom cannot run.
vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('@rerun/ui/inbox', () => ({ InboxRow: () => null }))
vi.mock('@rerun/ui/primitives', async importOriginal => ({
    ...(await importOriginal<object>()),
    ScrollFade: ({ children, scrollRef }: { children: ReactNode; scrollRef?: RefObject<HTMLDivElement | null> }) => createElement('div', { ref: scrollRef }, children),
}))

type Observed = { callback: IntersectionObserverCallback; disconnected: boolean }
let observers: Observed[] = []
class FakeIntersectionObserver {
    private observed: Observed
    constructor(callback: IntersectionObserverCallback) {
        this.observed = { callback, disconnected: false }
        observers.push(this.observed)
    }
    observe() {}
    disconnect() {
        this.observed.disconnected = true
    }
}

const { AgentChatsList } = await import('./AgentChatsList')
const { forgetLastKnown } = await import('@/lib/reads/last-known')
// happy-dom cancels the Web Animations motion starts, and vitest reports each cancel as an error.
const { MotionGlobalConfig } = await import('motion')
MotionGlobalConfig.skipAnimations = true

export const UNFILED = { folder: 'none' }

export const minutesAgo = (minutes: number) => new Date(Date.parse('2026-11-23T12:00:00Z') - minutes * 60_000).toISOString()

export const entry = (id: string, updatedAt: string): SessionHistoryEntry => ({
    id,
    agentId: 'a',
    engineSessionId: `engine-${id}`,
    title: `${id} title`,
    status: 'idle',
    updatedAt,
    source: 'dashboard',
    originAgentId: null,
    originAgentName: null,
    automationName: null,
    outcome: null,
    kind: 'thread',
    createdAt: updatedAt,
    firstMessage: null,
    archivedAt: null,
})

export let container: HTMLDivElement
let root: Root

export function mountChatsList() {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    observers = []
    actionQueue.enabled = false
    actionQueue.last = Promise.resolve()
    listAgentSessionsAction.mockReset()
    listAgentThreadPlacesAction.mockReset().mockImplementation(async () => places.current)
    listThreadFoldersAction.mockReset().mockImplementation(async () => folderBook.current)
    archiveConversationsAction.mockReset().mockImplementation(settleAll)
    restoreConversationsAction.mockReset().mockImplementation(settleAll)
    deleteConversationsAction.mockReset().mockImplementation(settleAll)
    listFinishedThreadsAction.mockReset().mockResolvedValue([])
    toastError.mockReset()
    markUnread.mockReset().mockResolvedValue(true)
    folderBook.current = { folders: [], available: false }
    fileThreadAction.mockReset().mockResolvedValue({ ok: true })
    createThreadFolderAction.mockReset()
    onThreadGone.mockReset()
    onSelect.mockReset()
    places.current = { chats: 2, fromCoworkers: 1, routines: [{ name: 'Daily digest', byTitle: false, source: 'schedule', runs: 3, lastFailed: true }] }
    attention.current = []
    unseen.runs = []
    unseen.prefs = {}
    forgetLastKnown()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
}

export function unmountChatsList() {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
}

// The list closed, then opened again in the same tab.
export async function reopen() {
    act(() => root.unmount())
    root = createRoot(container)
    await render()
}

export const serveActionsOneByOne = () => void (actionQueue.enabled = true)

export const onThreadGone = vi.fn()
export const onSelect = vi.fn()

export async function render(initialFilter: 'all' | 'needs' = 'all', extra: { pinned?: ReactNode; labels?: { title: string; create: string } } = {}) {
    await act(async () => {
        root.render(createElement(AgentChatsList, { agentId: 'a', agentName: 'Closer', activeSessionId: null, initialFilter, onSelect, onRename: vi.fn(), onThreadGone, onCreateNew: vi.fn(), onClose: vi.fn(), ...extra }))
    })
}

export async function scrollToTheEnd() {
    await act(async () => {
        observers.filter(observed => !observed.disconnected).at(-1)?.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
}

export const titles = () => [...container.querySelectorAll('button span.truncate.text-sm')].map(node => node.textContent)

export const chip = (label: string) => [...container.querySelectorAll('button')].find(button => button.textContent?.startsWith(label))!

export { adoptEngineSessionAction, archiveConversationAction, archiveConversationsAction, attention, createThreadFolderAction, deleteConversationsAction, fileThreadAction, folderBook, listAgentSessionsAction, listAgentThreadPlacesAction, listArchivedAgentSessionsAction, listFinishedThreadsAction, listThreadFoldersAction, markUnread, places, restoreConversationAction, restoreConversationsAction, toastError, unseen }
