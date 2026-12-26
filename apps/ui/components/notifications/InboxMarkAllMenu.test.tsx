// @vitest-environment happy-dom
import { InboxSurface, type InboxEntry } from '@rerun/ui/inbox'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { InboxMarkAllMenu } = await import('./InboxMarkAllMenu')

const item = (id: string, patch: Partial<InboxEntry>): InboxEntry => ({ id, agentId: 'a1', agentName: 'Scout', status: 'awaiting_approval', title: id, message: null, updatedAt: null, ...patch })
const approval = item('approval', {})
const connector = item('connector', { status: 'awaiting_connector' })
const error = item('error', { status: 'error', count: 3 })
const mention = item('mention', { status: 'mentioned' })

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.clearAllMocks()
})

const onMarkRead = vi.fn()
const onClearAll = vi.fn()
const onBusyChange = vi.fn()
const menu = (items: InboxEntry[]) => createElement(InboxMarkAllMenu<InboxEntry>, { items, onMarkRead, onClearAll, onBusyChange })
const render = (items: InboxEntry[]) => act(() => root.render(menu(items)))
const trigger = () => document.querySelector<HTMLButtonElement>('[aria-label="Mark notifications as read"]')
const open = () =>
    act(() => {
        trigger()!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
const labels = () => menuItems().map(entry => entry.textContent)
const choose = (label: string) =>
    act(() => {
        menuItems()
            .find(entry => entry.textContent === label)!
            .click()
    })
const dialog = () => document.querySelector('[role="alertdialog"]')

describe('InboxMarkAllMenu', () => {
    it('counts what only informs, as the rows do, and the requests apart', () => {
        render([approval, connector, error, mention])
        open()
        expect(labels()).toEqual(['Mark 4 notifications as read', 'Clear all, including 2 requests'])
    })

    it('hands over what only informs and leaves the requests', () => {
        render([approval, error, mention])
        open()
        choose('Mark 4 notifications as read')
        expect(onMarkRead).toHaveBeenCalledWith([error, mention])
        expect(onClearAll).not.toHaveBeenCalled()
    })

    it('marks what it counted, not what arrived while it was open', () => {
        render([approval, error])
        open()
        render([approval, error, mention])
        choose('Mark 3 notifications as read')
        expect(onMarkRead).toHaveBeenCalledWith([error])
    })

    it('has nothing to mark when only requests are left', () => {
        render([approval])
        open()
        expect(labels()).toEqual(['No notification to mark', 'Clear all, including 1 request'])
        expect(menuItems()[0].hasAttribute('data-disabled')).toBe(true)
    })

    it('offers no clear all without a request', () => {
        render([error])
        open()
        expect(labels()).toEqual(['Mark 3 notifications as read'])
    })

    it('clears everything only once the confirmation says what is left unanswered', () => {
        render([approval, connector, error])
        open()
        choose('Clear all, including 2 requests')
        expect(onClearAll).not.toHaveBeenCalled()
        expect(dialog()!.textContent).toContain('2 waiting requests leave the inbox without an answer')
        act(() => [...dialog()!.querySelectorAll('button')].find(button => button.textContent === 'Clear all')!.click())
        expect(onClearAll).toHaveBeenCalledWith([approval, connector, error])
    })

    it('is not there on an empty list', () => {
        render([])
        expect(trigger()).toBeNull()
    })
})

describe('InboxMarkAllMenu in the inbox card', () => {
    const renderCard = (items: InboxEntry[]) => root.render(createElement(InboxSurface<InboxEntry>, { items, open: true, onOpenChange: () => {}, onOpenItem: () => {}, showSettings: false, headerAction: menu(items) }))
    const openIn = (items: InboxEntry[]) => {
        act(() => renderCard(items))
        onMarkRead.mockImplementation((marked: InboxEntry[]) => renderCard(items.filter(entry => !marked.includes(entry))))
        onBusyChange.mockClear()
        open()
        expect(onBusyChange).toHaveBeenLastCalledWith(true)
    }

    it('sits at the top of the card', () => {
        act(() => renderCard([error]))
        expect(trigger()).not.toBeNull()
    })

    it('reports its closing while a request stays in the list', () => {
        openIn([approval, error])
        choose('Mark 3 notifications as read')
        expect(onBusyChange).toHaveBeenLastCalledWith(false)
    })

    it('reports its closing when marking empties the list and takes the menu away', () => {
        openIn([error])
        choose('Mark 3 notifications as read')
        expect(trigger()).toBeNull()
        expect(onBusyChange).toHaveBeenLastCalledWith(false)
    })

    it('stays busy while the confirmation is up', () => {
        openIn([approval, error])
        choose('Clear all, including 1 request')
        expect(dialog()).not.toBeNull()
        expect(onBusyChange).toHaveBeenLastCalledWith(true)
    })
})
