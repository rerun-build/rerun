// @vitest-environment happy-dom
import { act } from 'react'
import { expect, it, vi } from 'vitest'
import { mountsInboxSurface, render } from './InboxSurface.harness'

mountsInboxSurface()

it('leaves the card open on an Escape a menu above it already took, and closes it on the next one', () => {
    const onOpenChange = vi.fn()
    render({ onOpenChange })
    const escape = () => new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })
    const taken = escape()
    taken.preventDefault()
    act(() => void document.dispatchEvent(taken))
    expect(onOpenChange).not.toHaveBeenCalled()
    act(() => void document.dispatchEvent(escape()))
    expect(onOpenChange).toHaveBeenCalledWith(false)
})
