// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { QueuedMessage } from '@/lib/chat/queued-message'

import { QueuedMessagePill } from './QueuedMessagePill'

const ROW = 28
const line = (id: string): QueuedMessage => ({ id, text: `Message ${id}`, createdAt: 0, behindRunId: 'run-1' })
const three = [line('a'), line('b'), line('c')]

let container: HTMLDivElement
let root: Root
const realRect = HTMLElement.prototype.getBoundingClientRect

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    // happy-dom lays nothing out: each line of the list gets the place its index gives it.
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        const list = this.tagName === 'LI' ? this.parentElement : this.tagName === 'UL' ? this : null
        if (!list) return realRect.call(this)
        const top = this.tagName === 'LI' ? Array.from(list.children).indexOf(this) * ROW : 0
        const height = this.tagName === 'LI' ? ROW : list.children.length * ROW
        return { x: 0, y: top, top, left: 0, right: 300, bottom: top + height, width: 300, height, toJSON: () => ({}) } as DOMRect
    }
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    HTMLElement.prototype.getBoundingClientRect = realRect
})

function show(items: QueuedMessage[], { pending = false, onMove = vi.fn() } = {}) {
    act(() => root.render(<QueuedMessagePill items={items} busy pending={pending} onSendNow={() => {}} onRemove={() => {}} onMove={onMove} onClear={() => {}} />))
    return onMove
}

const lines = () => Array.from(container.querySelectorAll<HTMLLIElement>('li'))

async function press(target: Element, key: string, code = key) {
    await act(async () => {
        target.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
        await new Promise(resolve => setTimeout(resolve, 0))
    })
}

describe('QueuedMessagePill', () => {
    it('lets a line of two or more be picked up, named for what it is', () => {
        show(three)
        expect(lines()).toHaveLength(3)
        for (const item of lines()) {
            expect(item.getAttribute('aria-roledescription')).toBe('queued message')
            expect(item.tabIndex).toBe(0)
        }
    })

    it('moves the third line to the front from the keyboard', async () => {
        const onMove = show(three)
        const third = lines()[2]!
        third.focus()
        await press(third, ' ', 'Space')
        await press(third, 'ArrowUp')
        await press(third, 'ArrowUp')
        await press(third, ' ', 'Space')
        expect(onMove).toHaveBeenCalledWith('c', 'a')
    })

    it('leaves a press on a button of the line to the button', async () => {
        const onMove = show(three)
        const remove = lines()[2]!.querySelector('button[aria-label="Remove queued message"]')!
        await press(remove, ' ', 'Space')
        await press(remove, 'ArrowUp')
        await press(remove, ' ', 'Space')
        expect(onMove).not.toHaveBeenCalled()
    })

    it('holds the order while a stop is under way', () => {
        show(three, { pending: true })
        for (const item of lines()) expect(item.getAttribute('aria-disabled')).toBe('true')
    })

    it('keeps a single message as one line, with nothing to drag', () => {
        show([line('a')])
        const [only] = lines()
        expect(lines()).toHaveLength(1)
        expect(only!.hasAttribute('aria-roledescription')).toBe(false)
        expect(only!.hasAttribute('tabindex')).toBe(false)
        expect(only!.textContent).toContain('QueuedMessage a')
        expect(container.querySelector('[aria-label="Remove all queued messages"]')).toBeNull()
    })

    describe('rewriting a line', () => {
        const REF = '[Attachments added to your workspace: chat-uploads/leads.csv]'
        const edits = () => ({ onEdit: vi.fn(), onSaveEdit: vi.fn(), onCancelEdit: vi.fn() })

        function open(items: QueuedMessage[], editingId: string | null, { busy = true } = {}) {
            const calls = edits()
            act(() => root.render(<QueuedMessagePill items={items} busy={busy} pending={false} onSendNow={() => {}} onRemove={() => {}} onMove={() => {}} onClear={() => {}} editingId={editingId} {...calls} />))
            return calls
        }

        const field = () => container.querySelector('textarea')!
        const button = (name: string) => Array.from(container.querySelectorAll('button')).find(item => item.textContent === name)
        const pencils = () => Array.from(container.querySelectorAll<HTMLButtonElement>('[aria-label="Edit queued message"]'))

        async function write(text: string) {
            await act(async () => {
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), text)
                field().dispatchEvent(new Event('input', { bubbles: true }))
            })
        }

        it('opens from the pencil of the line', () => {
            const { onEdit } = open(three, null)
            act(() => pencils()[1].click())
            expect(onEdit).toHaveBeenCalledWith('b')
        })

        it('saves on Enter with the files the message carried', async () => {
            const { onSaveEdit } = open([{ ...line('a'), text: `Clean this\n\n${REF}` }, line('b')], 'a')
            expect(field().value).toBe('Clean this')
            expect(container.textContent).toContain('leads.csv')
            await write('Clean that')
            await press(field(), 'Enter')
            expect(onSaveEdit).toHaveBeenCalledWith('a', `Clean that\n\n${REF}`)
        })

        it('gives up on Escape', async () => {
            const { onSaveEdit, onCancelEdit } = open(three, 'a')
            await write('Something else')
            await press(field(), 'Escape')
            expect(onCancelEdit).toHaveBeenCalledTimes(1)
            expect(onSaveEdit).not.toHaveBeenCalled()
        })

        it('says the queue waits for the first message, which leaves on saving once no run holds it', () => {
            open(three, 'a')
            expect(container.textContent).toContain('Waits for your edit')
            expect(button('Save')).toBeTruthy()
            open(three, 'a', { busy: false })
            expect(button('Send')).toBeTruthy()
        })

        it('offers no other edit while one is open, whose words it would drop', () => {
            open(three, 'b')
            expect(lines().map(item => item.querySelector('[aria-label="Edit queued message"]')?.tagName)).toEqual([undefined, 'TEXTAREA', undefined])
        })

        it('opens the field in the line of a message alone, which stays in place', () => {
            open([line('a')], null)
            const [only] = lines()
            open([line('a')], 'a')
            expect(lines()[0]).toBe(only)
            expect(only!.contains(field())).toBe(true)
            expect(container.textContent).toContain('Waits for your edit')
            open([line('a')], null)
            expect(lines()[0]).toBe(only)
        })

        it('keeps the field, and the caret in it, when the message before it leaves', async () => {
            open([line('a'), line('b')], 'b')
            const before = field()
            await write('Message b, corrected')
            open([line('b')], 'b')
            expect(field()).toBe(before)
            expect(field().value).toBe('Message b, corrected')
        })

        it('offers no edit on a voice message', () => {
            open([{ ...line('a'), text: 'hello\n\n<voice src="voice/a.webm" ms="1000" peaks="09">' }, line('b')], null)
            expect(pencils().map(item => item.disabled)).toEqual([true, false])
        })
    })
})
