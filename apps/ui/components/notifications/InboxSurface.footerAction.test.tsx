// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { mountsInboxSurface, render } from './InboxSurface.harness'

mountsInboxSurface()

const action = createElement('button', { 'data-quick-reply-start': true })
const closeButton = () => document.querySelector<HTMLButtonElement>('[aria-label="Close notifications"]')

describe.each(['pill', 'row'] as const)('the footer of the %s card', trigger => {
    it('holds the action the app brings, beside the counts that close the card', () => {
        const onOpenChange = vi.fn()
        render({ trigger, onOpenChange, footerAction: action })
        expect(document.querySelector('[data-quick-reply-start]')).not.toBeNull()
        act(() => closeButton()!.click())
        expect(onOpenChange).toHaveBeenCalledWith(false)
    })
})

it('adds no footer to the row card without an action', () => {
    render({ trigger: 'row' })
    expect(closeButton()).toBeNull()
})

it('keeps the pill card’s footer without an action', () => {
    render({ trigger: 'pill' })
    expect(closeButton()).not.toBeNull()
})
