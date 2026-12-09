// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { usePanelFocusRequest } from './usePanelFocusRequest'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    container = document.createElement('div')
    root = createRoot(container)
})

afterEach(() => act(() => root.unmount()))

function Panel({ focusSlug, onFocusConsumed, onFocus }: { focusSlug: string | null; onFocusConsumed: () => void; onFocus: (slug: string) => void }) {
    usePanelFocusRequest(focusSlug, onFocusConsumed, onFocus)
    return null
}

describe('a panel asked to open on one item', () => {
    it('opens it once, then hands the request back', () => {
        const onFocus = vi.fn()
        const onFocusConsumed = vi.fn()
        act(() => root.render(createElement(Panel, { focusSlug: 'hook', onFocusConsumed, onFocus })))
        act(() => root.render(createElement(Panel, { focusSlug: 'hook', onFocusConsumed, onFocus })))
        expect(onFocus).toHaveBeenCalledTimes(1)
        expect(onFocus).toHaveBeenCalledWith('hook')
        expect(onFocusConsumed).toHaveBeenCalledTimes(1)
    })

    it('does nothing without a request', () => {
        const onFocus = vi.fn()
        const onFocusConsumed = vi.fn()
        act(() => root.render(createElement(Panel, { focusSlug: null, onFocusConsumed, onFocus })))
        expect(onFocus).not.toHaveBeenCalled()
        expect(onFocusConsumed).not.toHaveBeenCalled()
    })
})
