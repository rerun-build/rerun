// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { MAX_OPEN_CHATS } from '@rerun/contracts'
import { NEW_THREAD_TITLE, type SessionTab } from '@/hooks/useSessionTabs'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: unknown) => unknown) => select({ sessions: [] }) }))
vi.mock('@/supabase/client', () => ({ createClient: vi.fn() }))

const { OpenChatsTabs } = await import('./OpenChatsTabs')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const general: SessionTab = { uid: 'general:agent', id: null, title: 'General', kind: 'general' }
const threads: SessionTab[] = Array.from({ length: MAX_OPEN_CHATS }, (_, i) => ({ uid: `t${i + 1}`, id: `s${i + 1}`, title: `Thread ${i + 1}` }))
const draft: SessionTab = { uid: 'draft', id: null, title: NEW_THREAD_TITLE }

let unmount = () => {}
afterEach(() => unmount())

function renderRow(tabs: SessionTab[], unseenIds?: ReadonlySet<string>, handlers: { onSelect?: (index: number) => void; onMove?: (from: number, to: number) => void } = {}) {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    act(() => root.render(createElement(OpenChatsTabs, { tabs, activeIndex: tabs.length - 1, onSelect: () => {}, onClose: () => {}, onCreate: () => {}, unseenIds, ...handlers })))
    unmount = () => {
        act(() => root.unmount())
        host.remove()
    }
    return host
}

describe('OpenChatsTabs', () => {
    it('keeps every open thread in the row, each one closable, with nothing folded away', () => {
        const openThreads = [...threads, draft]
        const host = renderRow([general, ...openThreads])
        const labels = [...host.querySelectorAll('button')].map(button => button.getAttribute('aria-label') ?? '')

        expect([...host.querySelectorAll('[data-active] span.truncate')].map(node => node.textContent)).toEqual(openThreads.map(tab => tab.title))
        expect(labels.filter(label => label.startsWith('Close '))).toEqual(openThreads.map(tab => `Close ${tab.title}`))
        expect(host.querySelector('[aria-haspopup="menu"]')).toBeNull()
    })

    // RER-927: General, behind another tab, says it holds a result its coworker's number counts.
    it('marks General when its conversation is one the number counts', () => {
        const dot = (host: HTMLElement) => host.querySelector('[data-general-tab] [role="img"][aria-label="Not opened yet"]')

        expect(dot(renderRow([{ ...general, id: 'g1' }, threads[0]], new Set(['g1'])))).not.toBeNull()
        unmount()
        expect(dot(renderRow([{ ...general, id: 'g1' }, threads[0]], new Set(['s1'])))).toBeNull()
    })

    it('still opens a thread on a click once its tabs can be dragged, and moves nothing for it', () => {
        const onSelect = vi.fn()
        const onMove = vi.fn()
        const host = renderRow([general, ...threads.slice(0, 3)], undefined, { onSelect, onMove })
        const second = [...host.querySelectorAll<HTMLButtonElement>('[data-active] button')].find(button => button.textContent === 'Thread 2')!
        act(() => {
            second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
            second.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 10, clientY: 10 }))
            second.click()
        })
        expect(onSelect).toHaveBeenCalledWith(2)
        expect(onMove).not.toHaveBeenCalled()
    })
})
