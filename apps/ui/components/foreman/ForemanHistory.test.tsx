// @vitest-environment happy-dom
import type { Conversation } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const list = vi.hoisted(() => ({ onRename: null as ((id: string, title: string) => Promise<boolean>) | null }))
const renameSessionAction = vi.hoisted(() => vi.fn())

vi.mock('@/components/agent/sheet/AgentChatsList', () => ({
    AgentChatsList: (props: { onRename: (id: string, title: string) => Promise<boolean> }) => {
        list.onRename = props.onRename
        return null
    },
}))
vi.mock('@/app/api/_actions/session.actions', () => ({ renameSessionAction }))
vi.mock('@/hooks/useForemanName', () => ({ useForemanName: () => ({ named: 'no', name: '' }) }))
vi.mock('@/hooks/useUnseenGroups', () => ({ useCountedUnseenSessionIds: () => new Set() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { ForemanHistory } = await import('./ForemanHistory')
const { useForemanThreadsStore } = await import('@/stores/foreman-threads.store')

const onChanged = vi.fn()
const titles = () => useForemanThreadsStore.getState().conversations.map(conversation => conversation.title)
let container: HTMLDivElement
let root: Root

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    onChanged.mockClear()
    useForemanThreadsStore.setState({ conversations: [{ id: 'thread-1', title: 'Quarterly review', kind: 'thread' } as Conversation] })
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    const noop = () => {}
    await act(async () => root.render(createElement(ForemanHistory, { open: true, onOpenChange: noop, waiting: false, activeThreadId: 'thread-1', onOpenGeneral: noop, onOpenThread: noop, onNewTask: noop, onThreadGone: noop, onChanged, general: null, generalBusy: false, onResetGeneral: noop })))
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
