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
        expect(lines()).toHaveLength(0)
        expect(container.textContent).toContain('Message a')
    })
})
