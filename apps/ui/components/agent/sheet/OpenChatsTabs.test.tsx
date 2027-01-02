// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { SessionRename, SessionRenameState } from '@/components/agent/sheet/SessionRename'
import { NEW_THREAD_TITLE, type SessionTab } from '@/hooks/useSessionTabs'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: unknown) => unknown) => select({ sessions: [] }) }))
vi.mock('@/supabase/client', () => ({ createClient: vi.fn() }))
const markUnread = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@/stores/unseen-runs.store', () => ({ useUnseenRunsStore: (select: (state: unknown) => unknown) => select({ markUnread }) }))

const { OpenChatsTabs } = await import('./OpenChatsTabs')

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const general: SessionTab = { uid: 'general:agent', id: null, title: 'General', kind: 'general' }
const threads: SessionTab[] = Array.from({ length: 15 }, (_, i) => ({ uid: `t${i + 1}`, id: `s${i + 1}`, title: `Thread ${i + 1}` }))
const draft: SessionTab = { uid: 'draft', id: null, title: NEW_THREAD_TITLE }

let unmount = () => {}
afterEach(() => unmount())

function mountRow() {
    const host = document.createElement('div')
    document.body.appendChild(host)
    const root = createRoot(host)
    unmount = () => {
        act(() => root.unmount())
        host.remove()
    }
    const show = (props: Pick<ComponentProps<typeof OpenChatsTabs>, 'tabs' | 'activeIndex'> & Partial<ComponentProps<typeof OpenChatsTabs>>) => act(() => root.render(createElement(OpenChatsTabs, { onSelect: () => {}, onClose: () => {}, onCreate: () => {}, ...props })))
    return { host, show }
}

function renderRow(tabs: SessionTab[], unseenIds?: ReadonlySet<string>, handlers: { onSelect?: (index: number) => void; onMove?: (from: number, to: number) => void; onCloseOthers?: (index: number) => void; deleteOf?: (tab: SessionTab) => (() => void) | undefined; deleteLockedReason?: string; rename?: SessionRename; onResetGeneral?: () => void; look?: 'chip' | 'browser' } = {}) {
    const { host, show } = mountRow()
    show({ tabs, activeIndex: tabs.length - 1, unseenIds, ...handlers })
    return host
}

describe('OpenChatsTabs', () => {
    // On the shell's frame the tab picked is the top of the surface under it, as a browser draws it.
    it('draws the tab picked as the top of the surface on the frame, and as a chip elsewhere', () => {
        const fillOf = (host: HTMLElement) => host.querySelector('[data-active="true"] .shell-tab')

        expect(fillOf(renderRow([general, threads[0]], undefined, { look: 'browser' }))).not.toBeNull()
        unmount()
        expect(fillOf(renderRow([general, threads[0]]))).toBeNull()
    })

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

    it('closes the other threads from the menu of a tab, and offers it only with another one open', () => {
        const rename: SessionRename = { rename: null, start: vi.fn(), cancel: vi.fn(), submit: vi.fn() }
        const onCloseOthers = vi.fn()
        const menuOf = (host: HTMLElement, title: string) => {
            const chip = [...host.querySelectorAll<HTMLElement>('[data-active]')].find(node => node.textContent === title)!
            act(() => void chip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })))
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Close other tabs')!
        }

        const host = renderRow([general, ...threads.slice(0, 3)], undefined, { onCloseOthers, rename })
        const entry = menuOf(host, 'Thread 2')
        expect(entry.hasAttribute('data-disabled')).toBe(false)
        act(() => entry.click())
        expect(onCloseOthers).toHaveBeenCalledWith(2)
        unmount()

        expect(menuOf(renderRow([general, threads[0]], undefined, { onCloseOthers, rename }), 'Thread 1').hasAttribute('data-disabled')).toBe(true)
    })

    it('deletes a thread from its menu, greyed with the reason on a machine that cannot, and never General nor a draft', () => {
        const rename: SessionRename = { rename: null, start: vi.fn(), cancel: vi.fn(), submit: vi.fn() }
        const remove = vi.fn()
        const deleteOf = ({ id }: SessionTab) => (id ? () => remove(id) : undefined)
        const entryOf = (host: HTMLElement, title: string) => {
            const chip = [...host.querySelectorAll<HTMLElement>('[data-active]')].find(node => node.textContent === title)!
            act(() => void chip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })))
            const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
            expect(items.length).toBeGreaterThan(0)
            return items.find(item => item.textContent === 'Delete')
        }
        const tabs = [{ ...general, id: 'general-row' }, threads[0], draft]

        const entry = entryOf(renderRow(tabs, undefined, { deleteOf, rename }), 'Thread 1')!
        act(() => entry.click())
        expect(remove).toHaveBeenCalledExactlyOnceWith('s1')
        unmount()

        expect(entryOf(renderRow(tabs, undefined, { deleteOf, rename }), 'General')).toBeUndefined()
        unmount()
        expect(entryOf(renderRow(tabs, undefined, { deleteOf, rename }), draft.title)).toBeUndefined()
        unmount()

        const locked = entryOf(renderRow(tabs, undefined, { deleteOf, deleteLockedReason: 'Update the machine', rename }), 'Thread 1')!
        expect(locked.hasAttribute('data-disabled')).toBe(true)
        expect(locked.closest('[data-slot="disabled-reason"]')).not.toBeNull()
    })

    // RER-1638: the id a coworker reads the conversation by, pasted in another one.
    it('copies the session id of a thread from its menu, once it has one', async () => {
        const writeText = vi.fn().mockResolvedValue(undefined)
        Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
        const rename: SessionRename = { rename: null, start: vi.fn(), cancel: vi.fn(), submit: vi.fn() }
        const copyOf = (host: HTMLElement, title: string) => {
            const chip = [...host.querySelectorAll<HTMLElement>('[data-active]')].find(node => node.textContent === title)!
            act(() => void chip.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })))
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Copy session ID')!
        }

        const entry = copyOf(renderRow([general, threads[0], draft], undefined, { rename }), 'Thread 1')
        await act(async () => entry.click())
        expect(writeText).toHaveBeenCalledWith('s1')
        unmount()

        expect(copyOf(renderRow([general, threads[0], draft], undefined, { rename }), NEW_THREAD_TITLE).hasAttribute('data-disabled')).toBe(true)
    })

    describe('« Mark as unread »', () => {
        const rename: SessionRename = { rename: null, start: vi.fn(), cancel: vi.fn(), submit: vi.fn() }
        const entryOf = (host: HTMLElement, title: string) => {
            const tab = [...host.querySelectorAll<HTMLElement>('[data-active]')].find(node => node.textContent === title)!
            act(() => void tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })))
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Mark as unread')
        }
        const dots = (host: HTMLElement) => [...host.querySelectorAll('[aria-label="Not opened yet"]')].map(dot => dot.closest('[data-active]')?.textContent)

        it('marks a thread from its tab, the active one included', () => {
            const entry = entryOf(renderRow([general, threads[0]], undefined, { rename }), 'Thread 1')!
            act(() => entry.click())
            expect(markUnread).toHaveBeenLastCalledWith('s1')
        })

        it('marks General, whether or not it can be started over', () => {
            const entry = entryOf(renderRow([{ ...general, id: 'g1' }, threads[0]], undefined, { rename }), 'General')!
            act(() => entry.click())
            expect(markUnread).toHaveBeenLastCalledWith('g1')
        })

        it('is greyed on a tab already unread and on a draft, and absent from a read-only row', () => {
            const unseen = new Set(['s1'])
            const disabled = (title: string) => {
                const greyed = entryOf(renderRow([general, threads[0], draft], unseen, { rename }), title)!.hasAttribute('data-disabled')
                unmount()
                return greyed
            }
            expect(disabled('Thread 1')).toBe(true)
            expect(disabled(NEW_THREAD_TITLE)).toBe(true)
            expect(entryOf(renderRow([general, threads[0]], unseen), 'Thread 1')).toBeUndefined()
        })

        it('puts a dot on every tab not opened yet', () => {
            expect(dots(renderRow([{ ...general, id: 'g1' }, threads[0], threads[1]], new Set(['g1', 's2'])))).toEqual(['General', 'Thread 2'])
        })
    })

    it('starts General over from its right-click menu, once General has a row', () => {
        const onResetGeneral = vi.fn()
        const resetOf = (host: HTMLElement) => {
            const tab = host.querySelector<HTMLElement>('[data-general-tab]')!
            act(() => void tab.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })))
            return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(item => item.textContent === 'Reset General…')
        }

        const entry = resetOf(renderRow([{ ...general, id: 'general-row' }, threads[0]], undefined, { onResetGeneral }))!
        act(() => entry.click())
        expect(onResetGeneral).toHaveBeenCalledTimes(1)
        unmount()

        expect(resetOf(renderRow([general, threads[0]], undefined, { onResetGeneral }))).toBeUndefined()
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

    // RER-2155: `alongTheRow` holds a drag inside the parent of the node dnd-kit moves, so a wrapper around each tab pins it in place.
    describe('a thread dragged along the row', () => {
        const TAB = 100
        const realRect = HTMLElement.prototype.getBoundingClientRect
        afterEach(() => {
            HTMLElement.prototype.getBoundingClientRect = realRect
        })

        // happy-dom lays nothing out: the row spans its tabs, and whatever holds or sits in one tab has that tab's place.
        function layTabsOut(host: HTMLElement) {
            const tabs = [...host.querySelectorAll<HTMLElement>('[data-active]:not([data-general-tab])')]
            HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
                const held = tabs.filter(tab => this.contains(tab) || tab.contains(this))
                return held.length === 1 ? new DOMRect(tabs.indexOf(held[0]) * TAB, 0, TAB, 36) : new DOMRect(0, 0, tabs.length * TAB, 36)
            }
            return tabs
        }

        const mouse = (target: EventTarget, type: string, clientX: number) =>
            act(async () => {
                target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY: 18 }))
                await new Promise(resolve => setTimeout(resolve, 0))
            })

        it('follows the mouse whole, and takes the place right after General where it is dropped', async () => {
            const onSelect = vi.fn()
            const onMove = vi.fn()
            const host = renderRow([general, ...threads.slice(0, 3)], undefined, { onSelect, onMove, look: 'browser' })
            const title = layTabsOut(host)[2].querySelector('button')!

            await mouse(title, 'mousedown', 250)
            await mouse(document, 'mousemove', 240)
            await mouse(document, 'mousemove', 50)

            const moved = title.closest<HTMLElement>('[style*="translate3d"]')!
            expect(moved.style.transform).toBe('translate3d(-200px, 0px, 0)')
            expect(moved.parentElement!.closest('[class*="clip-path"]')).toBeNull()
            expect(moved.classList).toContain('before:bg-background')

            await mouse(document, 'mouseup', 50)
            act(() => title.click())
            expect(onMove).toHaveBeenCalledExactlyOnceWith(3, 1)
            expect(onSelect).not.toHaveBeenCalled()
        })
    })

    // RER-1906: a title that changes turns into the new one letter by letter, whatever changed it.
    describe('a title that changes', () => {
        const quarterly: SessionTab = { uid: 'q', id: 's1', title: 'Quarterly review' }
        const renameOf = (rename: SessionRenameState | null): SessionRename => ({ rename, start: vi.fn(), cancel: vi.fn(), submit: vi.fn() })

        function mountRenamable() {
            const { host, show } = mountRow()
            return {
                host,
                show: (props: Partial<ComponentProps<typeof OpenChatsTabs>>) => show({ tabs: [general, quarterly], activeIndex: 1, onMove: () => {}, rename: renameOf(null), titlesRead: 0, ...props }),
                letters: () => host.querySelector('[data-active] span.truncate [aria-hidden]')?.textContent ?? null,
            }
        }

        it('scrambles once the field that renamed it closes, from the title it replaced', () => {
            const { host, show, letters } = mountRenamable()
            show({})
            expect(letters()).toBeNull()
            show({ rename: renameOf({ id: 's1', status: 'saving', focus: true }) })
            expect(host.querySelector('input')).not.toBeNull()
            // The title is written while the field is still there.
            show({ tabs: [general, { ...quarterly, title: 'Pipeline' }], rename: renameOf({ id: 's1', status: 'saving', focus: true }) })
            show({ tabs: [general, { ...quarterly, title: 'Pipeline' }] })
            expect(letters()).toBe('Quarterly review')
            expect(host.querySelector('[data-active] span.truncate .sr-only')?.textContent).toBe('Pipeline')
        })

        it('scrambles nothing once a rename is cancelled, nor on the way to another tab', () => {
            const { show, letters } = mountRenamable()
            show({})
            show({ rename: renameOf({ id: 's1', status: 'editing', focus: true }) })
            show({})
            show({ activeIndex: 0 })
            show({ activeIndex: 1 })
            expect(letters()).toBeNull()
        })

        it('scrambles when Rerun names a new conversation, and not when the hub is read again', () => {
            const { show, letters } = mountRenamable()
            show({ tabs: [general, { ...quarterly, title: NEW_THREAD_TITLE }] })
            show({ titlesRead: 1 })
            expect(letters()).toBeNull()
            show({ tabs: [general, { ...quarterly, title: 'Bakeries in Lyon' }], titlesRead: 1 })
            expect(letters()).toBe('Quarterly review')
        })
    })
})
