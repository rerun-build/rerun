// @vitest-environment happy-dom
import type { Conversation } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionRename } from '@/components/agent/sheet/SessionRename'
import type { SessionTab } from '@/hooks/useSessionTabs'

// The Chief of Staff's "+" used to swap the thread on screen for the new one: its bar only ever held
// General and the conversation on screen, where a coworker's keeps every thread opened.

type TabsProps = { rename: SessionRename; tabs: SessionTab[]; activeIndex: number; onSelect: (index: number) => void; onClose: (index: number) => void; onCreate: () => void; onArchive: (index: number) => void; deleteOf: (tab: SessionTab) => (() => void) | undefined }
const bar = vi.hoisted(() => ({ props: null as TabsProps | null, workspaceId: 1, generalId: null as string | null, archive: vi.fn(), askDelete: vi.fn(), drag: vi.fn() }))

vi.mock('@/components/agent/sheet/OpenChatsTabs', () => ({
    OpenChatsTabs: (props: TabsProps) => {
        bar.props = props
        return null
    },
}))
vi.mock('@/hooks/useArchiveConversation', () => ({ useArchiveConversation: () => bar.archive }))
vi.mock('@/hooks/useDeleteConversation', async () => {
    const { createElement: draw } = await import('react')
    return { useDeleteConversation: () => ({ ask: bar.askDelete, dialog: draw('p', { 'data-testid': 'delete-dialog' }) }) }
})
vi.mock('@/app/api/_actions/session.actions', () => ({ renameSessionAction: vi.fn(async () => true), listArchivedAgentSessionsAction: vi.fn() }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: { getState: () => ({ selectAgent: vi.fn(), selectSpace: vi.fn() }) } }))
vi.mock('@/lib/foreman-open', () => ({ rememberForemanOpen: vi.fn() }))
vi.mock('@/lib/foreman-layout', () => ({ rememberForemanPlacement: vi.fn() }))
vi.mock('next-intl',() => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: bar.workspaceId } }) }))

const { ForemanTopBar } = await import('./ForemanTopBar')
const { useForemanTabs } = await import('./useForemanTabs')
const { selectForemanInThread, useForemanStore } = await import('@/stores/foreman.store')
const { useForemanThreadsStore } = await import('@/stores/foreman-threads.store')

const written = new Set<string>()

function Harness() {
    const sessionId = useForemanStore(state => state.sessionId)
    const inThread = useForemanStore(selectForemanInThread)
    const draftId = useForemanStore(state => state.draftId)
    const blankDraft = draftId === sessionId && !written.has(sessionId)
    const store = useForemanStore.getState()
    const conversations = useForemanTabs({ sessionId, inThread, draftId, blankDraft, empty: !written.has(sessionId), threadOpenRequest: 0, threads: [], threadListRead: true, untitled: 'untitled', hasThreads: true, onScreen: false, onShowGeneral: store.showGeneral, onOpenThread: store.openThread, onDraftAgain: store.draftAgain })
    return createElement(ForemanTopBar, { conversations, generalId: bar.generalId, onNewTask: () => !blankDraft && store.newChat(), onDragPointerDown: bar.drag })
}

let container: HTMLDivElement
let root: Root

const render = () => act(() => root.render(createElement(Harness)))
const tabs = () => bar.props!.tabs.map(tab => tab.title)
const active = () => bar.props!.tabs[bar.props!.activeIndex]?.id
const press = (action: (props: TabsProps) => void) => act(() => action(bar.props!))
const writeInScreen = () => {
    written.add(useForemanStore.getState().sessionId)
    render()
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.clear()
    written.clear()
    bar.workspaceId = 1
    bar.generalId = null
    useForemanStore.getState().reset()
    useForemanStore.getState().setSurface('engine')
    useForemanStore.getState().setGeneral('general')
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    render()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('the Chief of Staff tabs', () => {
    // RER-927: its General tab never learns its row, which the mark of a result not opened yet reads.
    it("gives General's tab the row the list read", () => {
        expect(bar.props!.tabs[0].id).toBeNull()
        bar.generalId = 'general-row'
        render()
        expect(bar.props!.tabs[0].id).toBe('general-row')
    })

    it('keeps the thread on screen when + opens another one', () => {
        press(props => props.onCreate())
        const first = active()
        writeInScreen()
        press(props => props.onCreate())
        expect(tabs()).toEqual(['general', 'untitled', 'untitled'])
        expect(active()).not.toBe(first)
        expect(useForemanStore.getState().sessionId).toBe(active())
    })

    it('lands on the blank "New conversation" when + is pressed again', () => {
        press(props => props.onCreate())
        press(props => props.onCreate())
        expect(tabs()).toEqual(['general', 'untitled'])
    })

    it('adds a thread opened from elsewhere, and shows the tab clicked', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        act(() => useForemanStore.getState().openThread('thread-2'))
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null, 'thread-1', 'thread-2'])
        press(props => props.onSelect(1))
        expect(useForemanStore.getState().sessionId).toBe('thread-1')
        expect(active()).toBe('thread-1')
        press(props => props.onSelect(0))
        expect(useForemanStore.getState().sessionId).toBe('general')
        expect(bar.props!.activeIndex).toBe(0)
    })

    it('shows the neighbour when the tab on screen is closed, General after the last one', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        act(() => useForemanStore.getState().openThread('thread-2'))
        press(props => props.onClose(2))
        expect(useForemanStore.getState().sessionId).toBe('thread-1')
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null, 'thread-1'])
        press(props => props.onClose(1))
        expect(useForemanStore.getState().sessionId).toBe('general')
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null])
    })

    it('drops a "New conversation" left before anything was written in it', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        press(props => props.onCreate())
        press(props => props.onSelect(1))
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null, 'thread-1'])
    })

    // The tab reads its title in the list, which the sessions channel brings half a second later.
    it('archives a thread from its tab, and only closes a "New conversation" the hub never heard of', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        press(props => props.onArchive(1))
        expect(bar.archive).toHaveBeenCalledExactlyOnceWith('thread-1')
        press(props => props.onCreate())
        press(props => props.onArchive(2))
        expect(bar.archive).toHaveBeenCalledTimes(1)
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null, 'thread-1'])
    })

    it('asks to delete a thread from its tab, and never a "New conversation" the hub never heard of', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        press(props => props.deleteOf(props.tabs[1])!())
        expect(bar.askDelete).toHaveBeenCalledExactlyOnceWith('thread-1')
        press(props => props.onCreate())
        expect(bar.props!.deleteOf(bar.props!.tabs[2])).toBeUndefined()
    })

    it('drags by its bar, never by the confirmation it opens', () => {
        const hold = (selector: string) => act(() => void container.querySelector(selector)!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
        hold('[data-testid="delete-dialog"]')
        expect(bar.drag).not.toHaveBeenCalled()
        hold('[data-slot="tabs"]')
        expect(bar.drag).toHaveBeenCalledTimes(1)
    })

    it('writes a title renamed from its tab into the list at once', async () => {
        useForemanThreadsStore.setState({ conversations: [{ id: 'thread-1', title: 'Quarterly review', kind: 'thread' } as Conversation] })
        await act(async () => bar.props!.rename.submit('thread-1', 'Pipeline'))
        expect(useForemanThreadsStore.getState().conversations.map(conversation => conversation.title)).toEqual(['Pipeline'])
    })

    it('keeps its tabs per workspace', () => {
        act(() => useForemanStore.getState().openThread('thread-1'))
        act(() => root.unmount())
        bar.workspaceId = 2
        useForemanStore.getState().showGeneral()
        root = createRoot(container)
        render()
        expect(bar.props!.tabs.map(tab => tab.id)).toEqual([null])
    })
})
