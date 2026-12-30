// @vitest-environment happy-dom
import type { Conversation } from '@rerun/contracts'
import { act, createElement, type ComponentProps, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const list = vi.hoisted(() => ({ onRename: null as ((id: string, title: string) => Promise<boolean>) | null }))
const unread = vi.hoisted(() => ({ ids: new Set<string>(), mark: vi.fn(async () => true) }))
const renameSessionAction = vi.hoisted(() => vi.fn())

vi.mock('@/components/agent/sheet/AgentChatsList', () => ({
    AgentChatsList: (props: { onRename: (id: string, title: string) => Promise<boolean>; pinned: ReactNode }) => {
        list.onRename = props.onRename
        return props.pinned
    },
}))
vi.mock('@/app/api/_actions/session.actions', () => ({ renameSessionAction }))
vi.mock('@/hooks/useForemanName', () => ({ useForemanName: () => ({ named: 'no', name: '' }) }))
vi.mock('@/hooks/useUnseenGroups', () => ({ useCountedUnseenSessionIds: () => unread.ids }))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: (select: (state: unknown) => unknown) => select({ markUnread: unread.mark }) }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { ForemanHistory } = await import('./ForemanHistory')
const { useForemanThreadsStore } = await import('@/stores/foreman-threads.store')
// happy-dom cancels the Web Animations motion starts, and vitest reports each cancel as an error.
const { MotionGlobalConfig } = await import('motion')
MotionGlobalConfig.skipAnimations = true

const onChanged = vi.fn()
const titles = () => useForemanThreadsStore.getState().conversations.map(conversation => conversation.title)
let container: HTMLDivElement
let root: Root

const noop = () => {}
const show = (general: ComponentProps<typeof ForemanHistory>['general']) =>
    act(async () => root.render(createElement(ForemanHistory, { open: true, onOpenChange: noop, waiting: false, activeThreadId: 'thread-1', onOpenGeneral: noop, onOpenThread: noop, onNewTask: noop, onThreadGone: noop, onChanged, general, generalBusy: false, onResetGeneral: noop })))

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onChanged.mockClear()
    useForemanThreadsStore.setState({ conversations: [{ id: 'thread-1', title: 'Quarterly review', kind: 'thread' } as Conversation] })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    unread.ids = new Set()
    unread.mark.mockClear()
    await show(null)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

// RER-1906: the tab reads its title in the store, so it changes along with the row.
it('writes a title renamed from the history into the list at once', async () => {
    renameSessionAction.mockResolvedValue(true)
    expect(await act(async () => list.onRename!('thread-1', 'Pipeline'))).toBe(true)
    expect(titles()).toEqual(['Pipeline'])
    expect(onChanged).toHaveBeenCalledOnce()
})

it('keeps the title when the rename is refused', async () => {
    renameSessionAction.mockResolvedValue(false)
    expect(await act(async () => list.onRename!('thread-1', 'Pipeline'))).toBe(false)
    expect(titles()).toEqual(['Quarterly review'])
    expect(onChanged).not.toHaveBeenCalled()
})

// RER-1913: General has no tab in the history, only this row.
it('marks General unread from the menu of its row, once spoken in and not unread already', async () => {
    const entryOfMenu = async () => {
        await act(async () => void document.querySelector<HTMLButtonElement>('button[aria-label="moreForGeneral"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })))
        return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'markUnread')!
    }
    expect((await entryOfMenu()).hasAttribute('data-disabled')).toBe(true)

    await show({ id: 'general-1', status: 'idle' })
    const entry = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'markUnread')!
    await act(async () => entry.click())
    expect(unread.mark).toHaveBeenCalledWith('general-1')
})
