// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { useQuoteSelection } = await import('./QuoteSelectionPill')

let container: HTMLDivElement
let root: Root
let selectionReads: ReturnType<typeof vi.spyOn>

const rootRef = createRef<HTMLDivElement>()
const onQuote = () => {}

function Chat() {
    const { pending } = useQuoteSelection({ rootRef, scroller: null, enabled: true, onQuote })
    return createElement(
        'div',
        { ref: rootRef },
        createElement('div', { 'data-message-id': 'm' }, createElement('p', { 'data-quote-text': '' }, 'Hello world')),
        pending && createElement('span', { 'data-reply-pill': '' }),
        createElement('textarea', { 'aria-label': 'composer' })
    )
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
        callback(0)
        return 0
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    act(() => root.render(createElement(Chat)))
    selectionReads = vi.spyOn(window, 'getSelection')
    selectionReads.mockClear()
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('useQuoteSelection', () => {
    // RER-766: every key typed in the composer looked for a passage to quote in the thread.
    it('does not read the selection for a key typed in a field', () => {
        const composer = container.querySelector('textarea')!
        act(() => composer.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true })))
        act(() => document.dispatchEvent(new Event('selectionchange')))
        expect(selectionReads).not.toHaveBeenCalled()
    })

    it('still reads it for a key released in the thread, and for a mouse release', () => {
        act(() => document.body.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowRight', shiftKey: true, bubbles: true })))
        expect(selectionReads).toHaveBeenCalledTimes(1)
        act(() => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
        expect(selectionReads).toHaveBeenCalledTimes(2)
    })

    it('still reads it for a selection dragged out of a message and released over the composer', () => {
        const composer = container.querySelector('textarea')!
        act(() => composer.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
        expect(selectionReads).toHaveBeenCalledTimes(1)
    })

    it('takes the Reply pill away once the selection collapses', () => {
        const text = container.querySelector('[data-quote-text]')!.firstChild!
        const range = document.createRange()
        range.setStart(text, 0)
        range.setEnd(text, 5)
        act(() => window.getSelection()!.addRange(range))
        act(() => document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })))
        expect(container.querySelector('[data-reply-pill]')).not.toBeNull()
        act(() => window.getSelection()!.removeAllRanges())
        act(() => document.dispatchEvent(new Event('selectionchange')))
        expect(container.querySelector('[data-reply-pill]')).toBeNull()
    })
})
