// @vitest-environment happy-dom
import { act, createElement, type ReactNode, type RefObject } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionHistoryEntry, SessionHistoryPage, ThreadFolder, ThreadPlaces } from '@rerun/contracts'
import type { HistoryOptions } from '@/lib/chat/history-filter'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const listAgentSessionsAction = vi.hoisted(() => vi.fn<(agentId: string, filter?: string, before?: string, options?: HistoryOptions) => Promise<SessionHistoryPage>>())
const places = vi.hoisted(() => ({ current: null as ThreadPlaces | null }))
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
    listThreadFoldersAction: vi.fn(async () => folderBook.current),
    createThreadFolderAction,
    renameThreadFolderAction: vi.fn(async () => ({ ok: true })),
    deleteThreadFolderAction: vi.fn(async () => ({ ok: true })),
    fileThreadAction,
}))
vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/app/api/_actions/session.actions', () => ({ listAgentSessionsAction, listAgentThreadPlacesAction: vi.fn(async () => places.current), adoptEngineSessionAction, listArchivedAgentSessionsAction, archiveConversationAction, restoreConversationAction, deleteConversationAction: vi.fn(), conversationsDeletableAction: vi.fn(async () => true), archiveConversationsAction, restoreConversationsAction, deleteConversationsAction, listFinishedThreadsAction }))
const unseen = vi.hoisted(() => ({ runs: [] as { session_id: string; agent_id: string }[], prefs: {} as unknown }))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: (select: (state: unknown) => unknown) => select({ runs: unseen.runs, markSeen: vi.fn() }) }))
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
// happy-dom cancels the Web Animations motion starts, and vitest reports each cancel as an error.
const { MotionGlobalConfig } = await import('motion')
MotionGlobalConfig.skipAnimations = true

const UNFILED = { folder: 'none' }

const minutesAgo = (minutes: number) => new Date(Date.parse('2026-11-23T12:00:00Z') - minutes * 60_000).toISOString()

const entry = (id: string, updatedAt: string): SessionHistoryEntry => ({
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

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    observers = []
    listAgentSessionsAction.mockReset()
    archiveConversationsAction.mockReset().mockImplementation(settleAll)
    restoreConversationsAction.mockReset().mockImplementation(settleAll)
    deleteConversationsAction.mockReset().mockImplementation(settleAll)
    listFinishedThreadsAction.mockReset().mockResolvedValue([])
    toastError.mockReset()
    folderBook.current = { folders: [], available: false }
    fileThreadAction.mockReset().mockResolvedValue({ ok: true })
    createThreadFolderAction.mockReset()
    onThreadGone.mockReset()
    onSelect.mockReset()
    places.current = { chats: 2, fromCoworkers: 1, routines: [{ name: 'Daily digest', byTitle: false, source: 'schedule', runs: 3, lastFailed: true }] }
    attention.current = []
    unseen.runs = []
    unseen.prefs = {}
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
})

const onThreadGone = vi.fn()
const onSelect = vi.fn()

async function render(initialFilter: 'all' | 'needs' = 'all', extra: { pinned?: ReactNode; labels?: { title: string; create: string } } = {}) {
    await act(async () => {
        root.render(createElement(AgentChatsList, { agentId: 'a', agentName: 'Closer', activeSessionId: null, initialFilter, onSelect, onRename: vi.fn(), onThreadGone, onCreateNew: vi.fn(), onClose: vi.fn(), ...extra }))
    })
}

async function scrollToTheEnd() {
    await act(async () => {
        observers.filter(observed => !observed.disconnected).at(-1)?.callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver)
    })
}

const titles = () => [...container.querySelectorAll('button span.truncate.text-sm')].map(node => node.textContent)

const chip = (label: string) => [...container.querySelectorAll('button')].find(button => button.textContent?.startsWith(label))!

describe('AgentChatsList', () => {
    const notOpened = () => [...container.querySelectorAll('[role="img"][aria-label="Not opened yet"]')].map(dot => dot.closest('button')?.querySelector('span.truncate')?.textContent)

    // RER-927: the threads its coworker's number counts are the ones marked, and none under « Only when I am needed ».
    it('marks the threads its coworker\'s number counts', async () => {
        unseen.runs = [{ session_id: 't1', agent_id: 'a' }]
        listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        expect(notOpened()).toEqual(['t1 title'])
        const weightOf = (title: string) => [...container.querySelectorAll('button span.truncate.text-sm')].find(node => node.textContent === title)?.className
        expect(weightOf('t1 title')).toContain('font-semibold')
        expect(weightOf('t2 title')).toContain('font-medium')
    })

    it('marks none under « Only when I am needed »', async () => {
        unseen.runs = [{ session_id: 't1', agent_id: 'a' }]
        unseen.prefs = { version: 2, scope: 'needed' }
        listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        expect(notOpened()).toEqual([])
    })

    it('archives a thread in one click: it folds into Archived, its tab closes, and Undo brings it back', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
        await render()

        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Archive t1 title"]')!.click())

        expect(archiveConversationAction).toHaveBeenCalledWith('t1')
        expect(onThreadGone).toHaveBeenCalledWith('t1')
        expect(titles()).toEqual(['t2 title'])
        expect(chip('Archived').textContent).toBe('Archived1')
        expect(container.textContent).toContain('Conversation archived')

        await act(async () => chip('Undo').click())

        expect(restoreConversationAction).toHaveBeenCalledWith('t1')
        expect(titles()).toEqual(['t1 title', 't2 title'])
        expect(container.textContent).not.toContain('Archived1')
    })

    it('loads the older threads from the cursor as the end of the list comes into view, once each', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: minutesAgo(2) })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t2', minutesAgo(2)), entry('t3', minutesAgo(3))], before: null })
        await render()

        await scrollToTheEnd()

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'chats', minutesAgo(2), UNFILED)
        expect(titles()).toEqual(['t1 title', 't2 title', 't3 title'])

        await scrollToTheEnd()
        expect(listAgentSessionsAction).toHaveBeenCalledTimes(2)
    })

    it('stops when a page brings nothing new', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        await render()

        await scrollToTheEnd()
        await scrollToTheEnd()

        expect(listAgentSessionsAction).toHaveBeenCalledTimes(2)
    })

    it('drops an older page that arrives after the place changed', async () => {
        let resolveOlder: (page: SessionHistoryPage) => void = () => {}
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockReturnValueOnce(new Promise(resolve => (resolveOlder = resolve)))
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), source: 'agent' }], before: null })
        await render()
        await scrollToTheEnd()

        await act(async () => chip('From coworkers').click())
        await act(async () => resolveOlder({ entries: [{ ...entry('stale', minutesAgo(9)), source: 'agent' }], before: null }))

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'coworkers', undefined, UNFILED)
        expect(titles()).toEqual(['peer title'])
    })

    it('keeps From coworkers when none is counted: a conversation left on the engine alone still shows there', async () => {
        places.current = { ...places.current!, fromCoworkers: 0 }
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), id: null, source: 'agent' }], before: null })
        await render()

        expect(chip('From coworkers').textContent?.trim()).toBe('From coworkers')
        await act(async () => chip('From coworkers').click())

        expect(titles()).toEqual(['peer title'])
    })

    it('offers to try again when an older page fails', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: minutesAgo(1) })
        listAgentSessionsAction.mockRejectedValueOnce(new Error('down'))
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t2', minutesAgo(2))], before: null })
        await render()

        await scrollToTheEnd()
        const retry = [...container.querySelectorAll('button')].find(button => button.textContent === "Couldn't load older conversations. Try again")
        expect(retry).toBeDefined()

        await act(async () => retry!.click())
        await scrollToTheEnd()

        expect(titles()).toEqual(['t1 title', 't2 title'])
    })

    it('opens on Chats, and lists the runs of one routine under its own line, counted', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        const run = { ...entry('r1', minutesAgo(3)), source: 'schedule' as const, automationName: 'Daily digest' }
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [run], before: null })
        await render()

        expect(listAgentSessionsAction).toHaveBeenCalledWith('a', 'chats', undefined, UNFILED)
        expect(chip('Chats').getAttribute('aria-current')).toBe('page')
        expect(chip('Daily digest').textContent).toBe('Daily digest3')

        await act(async () => chip('Daily digest').click())

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'automations', undefined, { routine: { name: 'Daily digest', byTitle: false }, folder: 'none' })
        expect(titles()).toEqual(['r1 title'])
        expect(container.textContent).not.toContain('Archived')
    })

    it('opens on Needs you when a request waits, without reading the history', async () => {
        attention.current = [{ id: 'w1', title: 'Which discount?', status: 'awaiting_question' }]
        await render()

        expect(chip('Needs you').getAttribute('aria-current')).toBe('page')
        expect(listAgentSessionsAction).not.toHaveBeenCalled()
    })

    it('searches every thread of the coworker once the typing pauses, and the field closes when left empty', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('old', minutesAgo(900))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        await render()

        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Search conversations"]')!.click())
        const field = container.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!
        await act(async () => {
            const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
            setValue.call(field, 'old')
            field.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => new Promise(resolve => setTimeout(resolve, 300)))

        expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'all', undefined, { query: 'old' })
        expect(titles()).toEqual(['old title'])
        expect(container.querySelector('[aria-current="page"]')).toBeNull()

        await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

        expect(container.querySelector('input[aria-label="Search conversations"]')).toBeNull()
        expect(titles()).toEqual(['t1 title'])
    })

    it('says so when a conversation another coworker opened cannot be adopted, and lets it be clicked again', async () => {
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
        listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('peer', minutesAgo(5)), id: null, source: 'agent', originAgentId: 'scout', originAgentName: 'Scout' }], before: null })
        adoptEngineSessionAction.mockRejectedValueOnce(new Error('engine unreachable'))
        await render()
        await act(async () => chip('From coworkers').click())
        const row = () => [...container.querySelectorAll('button')].find(button => button.textContent?.includes('peer title'))!

        await act(async () => row().click())

        expect(adoptEngineSessionAction).toHaveBeenCalledWith('a', 'engine-peer', 'peer title')
        expect(onSelect).not.toHaveBeenCalled()
        expect(toastError).toHaveBeenCalledWith('Something went wrong. Please try again.')
        expect(row().disabled).toBe(false)
    })

    // RER-1520: several threads archived or deleted in one go.
    describe('with threads ticked', () => {
        const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
        const box = (title: string) => container.querySelector<HTMLButtonElement>(`button[role="checkbox"][aria-label="Select ${title}"]`)!
        const shiftClick = (element: Element) => element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true }))
        const bar = () => container.querySelector('[role="toolbar"]')
        const four = () => ({ entries: ['t1', 't2', 't3', 't4'].map((id, index) => entry(id, minutesAgo(index + 1))), before: null })

        it('rises a bar once one is ticked: a click then ticks a row, Shift ticks the range, and Archive sends them at once', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            expect(bar()).toBeNull()

            await act(async () => box('t1 title').click())
            expect(bar()?.getAttribute('aria-label')).toBe('1 selected')

            const t2 = [...container.querySelectorAll('button')].find(button => button.textContent?.includes('t2 title'))!
            await act(async () => t2.click())
            expect(onSelect).not.toHaveBeenCalled()
            await act(async () => shiftClick(box('t4 title')))
            expect(bar()?.getAttribute('aria-label')).toBe('4 selected')

            await act(async () => chip('Archive').click())

            expect(archiveConversationsAction).toHaveBeenCalledWith(['t1', 't2', 't3', 't4'].map(conversationId => ({ conversationId })))
            expect(titles()).toEqual([])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1', 't2', 't3', 't4'])
            expect(bar()).toBeNull()
            expect(container.textContent).toContain('4 conversations archived')

            await act(async () => chip('Undo').click())
            expect(restoreConversationsAction).toHaveBeenCalledTimes(1)
            expect(titles()).toEqual(['t1 title', 't2 title', 't3 title', 't4 title'])
        })

        it('keeps the threads it archived out of the list once Archived is read again, and reads again after Undo', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            const reads = listArchivedAgentSessionsAction.mock.calls.length
            const archivedPage = (ids: string[]) => ({ entries: ids.map(id => ({ ...entry(id, minutesAgo(0)), archivedAt: minutesAgo(0) })), total: ids.length })

            // Read again after the archive, Archived now holds them while the page of the list still does.
            listArchivedAgentSessionsAction.mockResolvedValueOnce(archivedPage(['t1', 't2']))
            await act(async () => box('t1 title').click())
            await act(async () => box('t2 title').click())
            await act(async () => chip('Archive').click())

            expect(listArchivedAgentSessionsAction).toHaveBeenCalledTimes(reads + 1)
            expect(titles()).toEqual(['t3 title', 't4 title'])
            expect(chip('Archived').textContent).toBe('Archived2')

            listArchivedAgentSessionsAction.mockResolvedValueOnce({ entries: [], total: 0 })
            await act(async () => chip('Undo').click())

            expect(listArchivedAgentSessionsAction).toHaveBeenCalledTimes(reads + 2)
            expect(titles()).toEqual(['t1 title', 't2 title', 't3 title', 't4 title'])
            expect(container.textContent).not.toContain('Archived2')
        })

        it('ticks every thread shown from the box on top, and clears them from the bar', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            await render()
            await act(async () => box('t3 title').click())
            await act(async () => container.querySelector<HTMLButtonElement>('button[role="checkbox"][aria-label="Select all"]')!.click())
            expect(bar()?.getAttribute('aria-label')).toBe('4 selected')

            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Clear selection"]')!.click())
            expect(bar()).toBeNull()
        })

        it('ticks the finished threads older than the period, the ones the list has not loaded included', async () => {
            const running = { ...entry('busy', daysAgo(50)), status: 'working' as const }
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', daysAgo(1))], before: daysAgo(1) })
            listFinishedThreadsAction.mockResolvedValue([entry('week', daysAgo(10)), entry('month', daysAgo(40)), entry('quarter', daysAgo(100)), running])
            await render()
            await act(async () => box('t1 title').click())
            expect(listFinishedThreadsAction).toHaveBeenCalledWith('a', 'chats', UNFILED, 7)

            const trigger = [...container.querySelectorAll('button')].find(button => button.textContent === 'Select older than')!
            await act(async () => trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
            const item = (label: string) => [...document.querySelectorAll('[role="menuitem"]')].find(node => node.textContent?.startsWith(label))!
            expect(['1 week', '1 month', '3 months'].map(label => item(label).textContent)).toEqual(['1 week3', '1 month2', '3 months1'])

            await act(async () => (item('1 month') as HTMLElement).click())
            expect(bar()?.getAttribute('aria-label')).toBe('2 selected')

            await act(async () => chip('Archive').click())
            expect(archiveConversationsAction).toHaveBeenCalledWith([{ conversationId: 'month' }, { conversationId: 'quarter' }])
        })

        it('puts back only the thread the hub refused, and says why', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            archiveConversationsAction.mockResolvedValueOnce([
                { ok: true, conversationId: 't1' },
                { ok: false, error: 'The machine did not answer.', conversationId: 't2' },
            ])
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => box('t2 title').click())
            await act(async () => chip('Archive').click())

            expect(titles()).toEqual(['t2 title', 't3 title', 't4 title'])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1'])
            expect(toastError).toHaveBeenCalledWith('The machine did not answer.')
            expect(container.textContent).toContain('1 conversation archived')
        })

        it('deletes them once confirmed, an unopened thread from another coworker by its session', async () => {
            const unopened = { ...entry('x', minutesAgo(5)), id: null }
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1)), unopened], before: null })
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => box('x title').click())
            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Delete"]')!.click())

            expect(deleteConversationsAction).toHaveBeenCalledWith([{ conversationId: 't1' }, { agentId: 'a', sessionId: 'engine-x', title: 'x title' }])
            expect(onThreadGone.mock.calls.map(([id]) => id)).toEqual(['t1', 'adopted-engine-x'])
            expect(container.textContent).toContain('2 conversations deleted')
        })

        it('clears the selection on another place', async () => {
            listAgentSessionsAction.mockResolvedValueOnce(four())
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [], before: null })
            await render()
            await act(async () => box('t1 title').click())
            await act(async () => chip('Daily digest').click())
            expect(bar()).toBeNull()
        })
    })

    // RER-1025: the Chief of Staff's General has no tab of its own, so it sits on top of its chats.
    // RER-1643: the conversations of a coworker sorted into folders.
    describe('with folders', () => {
        const folder = (id: string, name: string, count: number, parentId: string | null = null): ThreadFolder => ({ id, name, parentId, count, conversationIds: [] })
        const menuItem = (label: string) => [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"]')].find(item => item.textContent?.includes(label)) as HTMLElement
        const openRowMenu = async (title: string) => {
            const trigger = container.querySelector(`button[aria-label="More for ${title}"]`) as HTMLButtonElement
            await act(async () => {
                trigger.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
            })
        }
        const openSubMenu = async (label: string) => {
            await act(async () => {
                menuItem(label).dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
            })
        }

        it('lists no folder and reads no place apart when the engine keeps none', async () => {
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            await render()

            expect(container.textContent).not.toContain('Folders')
            expect(container.querySelector('button[aria-label="More for t1 title"]')).not.toBeNull()
        })

        it('files a conversation from its menu: it leaves Chats at once, and the folder counts it', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 0), folder('f2', 'Acme', 1, 'f1')], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1)), entry('t2', minutesAgo(2))], before: null })
            await render()
            expect(container.textContent).toContain('Folders')

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('Acme').click())

            expect(fileThreadAction).toHaveBeenCalledWith('a', 't1', 'f2')
            expect(titles()).toEqual(['t2 title'])
        })

        it('puts the conversation back when the hub refuses to file it', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 0)], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            fileThreadAction.mockResolvedValueOnce({ ok: false, error: 'Update the machine of this workspace to sort conversations into folders.' })
            await render()

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('Clients').click())

            expect(titles()).toEqual(['t1 title'])
            expect(toastError).toHaveBeenCalledWith('Update the machine of this workspace to sort conversations into folders.')
        })

        it('opens a folder on its own conversations, and says so when it holds none', async () => {
            folderBook.current = { folders: [folder('f1', 'Clients', 1), folder('f2', 'Personal', 0)], available: true }
            listAgentSessionsAction.mockImplementation(async (_agentId, _filter, _before, options) => ({ entries: options?.folder === 'f1' ? [{ ...entry('filed', minutesAgo(1)), folderId: 'f1' }] : [entry('t1', minutesAgo(1))], before: null }))
            await render()

            await act(async () => chip('Clients').click())
            expect(listAgentSessionsAction).toHaveBeenLastCalledWith('a', 'all', undefined, { folder: 'f1' })
            expect(titles()).toEqual(['filed title'])

            await act(async () => chip('Personal').click())
            expect(container.textContent).toContain('Empty folder')
        })

        it('files the conversation in the folder its menu asked for, once named', async () => {
            folderBook.current = { folders: [], available: true }
            listAgentSessionsAction.mockResolvedValue({ entries: [entry('t1', minutesAgo(1))], before: null })
            createThreadFolderAction.mockResolvedValueOnce({ ok: true, folder: folder('f9', 'Clients', 0) })
            await render()

            await openRowMenu('t1 title')
            await openSubMenu('Move to folder')
            await act(async () => menuItem('New folder').click())
            // The field opens once the menu has closed, which Radix reports on a later tick.
            await act(() => new Promise(resolve => setTimeout(resolve, 20)))
            const field = container.querySelector('input[aria-label="Folder name"]') as HTMLInputElement
            await act(async () => {
                const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
                setValue.call(field, 'Clients')
                field.dispatchEvent(new Event('input', { bubbles: true }))
            })
            await act(async () => field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))

            expect(createThreadFolderAction).toHaveBeenCalledWith('a', 'Clients', null)
            expect(fileThreadAction).toHaveBeenCalledWith('a', 't1', 'f9')
        })

        it('knows which folder a conversation found by a search sits in, and takes it out from there', async () => {
            folderBook.current = { folders: [{ ...folder('f1', 'Clients', 1), conversationIds: ['filed'] }], available: true }
            // A search does not ask where its threads are filed: its entries say no folder.
            listAgentSessionsAction.mockImplementation(async (_agentId, _filter, _before, options) => ({ entries: options?.query ? [entry('filed', minutesAgo(1))] : [entry('t1', minutesAgo(1))], before: null }))
            await render()

            await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Search conversations"]')!.click())
            const field = container.querySelector<HTMLInputElement>('input[aria-label="Search conversations"]')!
            await act(async () => {
                const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
                setValue.call(field, 'filed')
                field.dispatchEvent(new Event('input', { bubbles: true }))
            })
            await act(async () => new Promise(resolve => setTimeout(resolve, 300)))
            expect(titles()).toEqual(['filed title'])

            await openRowMenu('filed title')
            await openSubMenu('Move to folder')
            expect(menuItem('Clients').getAttribute('aria-checked')).toBe('true')
            await act(async () => menuItem('Take out of folder').click())

            expect(fileThreadAction).toHaveBeenCalledWith('a', 'filed', null)
        })
    })

    describe('with a pinned row, as the Chief of Staff', () => {
        const general = createElement('p', { 'data-testid': 'general' }, 'General')
        const pinnedShown = () => container.querySelector('[data-testid="general"]') !== null

        it('shows it on top of Chats, and in place of the line that says there is none', async () => {
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [], before: null })
            await render('all', { pinned: general, labels: { title: 'Conversations', create: 'New conversation' } })

            expect(pinnedShown()).toBe(true)
            expect(container.textContent).not.toContain('No chat yet.')
            expect(container.textContent).toContain('Conversations')
            expect(container.querySelector('button[aria-label="New conversation"]')).not.toBeNull()
        })

        it('leaves it out of a routine and of Needs you', async () => {
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [entry('t1', minutesAgo(1))], before: null })
            listAgentSessionsAction.mockResolvedValueOnce({ entries: [{ ...entry('r1', minutesAgo(3)), source: 'schedule' as const, automationName: 'Daily digest' }], before: null })
            await render('all', { pinned: general })

            expect(titles()).toEqual(['t1 title'])
            expect(pinnedShown()).toBe(true)
            await act(async () => chip('Daily digest').click())
            expect(pinnedShown()).toBe(false)
            await act(async () => chip('Needs you').click())
            expect(pinnedShown()).toBe(false)
        })
    })
})
