// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { MessageAction } from '@/lib/chat/message-actions'

import { messageActionItems, type MessageActionAvailability } from './message-action-items'
import { MessageSelectionBar } from './MessageSelectionBar'

// happy-dom lays nothing out: the row takes the width its detail would, in a chat of `room` pixels.
const ROW_WIDTH: Record<string, number> = { keys: 440, labels: 336, icons: 180 }
let room = 600
let resized: () => void = () => {}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
        return Math.max(room, ROW_WIDTH[this.dataset.detail ?? ''] ?? 0)
    })
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room)
    vi.stubGlobal(
        'ResizeObserver',
        class {
            constructor(callback: () => void) {
                resized = callback
            }
            observe() {}
            unobserve() {}
            disconnect() {}
        }
    )
    room = 600
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
})

function show({ reactions = true, onAction = vi.fn(), onReact = vi.fn(), ...availability }: Partial<MessageActionAvailability> & { reactions?: boolean; onAction?: (action: MessageAction) => void; onReact?: (emoji: string) => void } = {}) {
    act(() =>
        root.render(
            <div data-message-id="m1">
                <MessageSelectionBar items={messageActionItems({ isUser: false, ...availability })} isUser={false} onAction={onAction} reactions={reactions ? { chips: [], onReact } : undefined} />
            </div>
        )
    )
}

function resizeTo(width: number) {
    room = width
    act(() => resized())
}

const bar = () => container.querySelector<HTMLElement>('[data-message-bar]')!
const row = () => container.querySelector<HTMLElement>('[data-detail]')!
const action = (name: string) => row().querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
const hasTooltip = (name: string) => action(name).dataset.slot === 'tooltip-trigger'

describe('MessageSelectionBar', () => {
    it('puts the reactions on their own row, above the actions', () => {
        show()
        const [reactions, actions] = Array.from(bar().children)
        expect(reactions.querySelectorAll('button')).toHaveLength(9)
        expect(actions).toBe(row())
        expect(Array.from(actions.querySelectorAll('button'), button => button.getAttribute('aria-label'))).toEqual(['Regenerate', 'Copy', 'Link', 'Fork', 'Delete'])
    })

    it('reacts with a thumbs down', () => {
        const onReact = vi.fn()
        show({ onReact })
        act(() => bar().querySelector<HTMLButtonElement>('button[aria-label="Thumbs down"]')!.click())
        expect(onReact.mock.calls).toEqual([['👎']])
    })

    it('has the actions alone in a conversation without reactions, and folds from that height', () => {
        show()
        expect(bar().className).toContain('[--message-bar-height:5rem]')
        show({ reactions: false })
        expect(Array.from(bar().children)).toEqual([row()])
        expect(bar().className).toContain('[--message-bar-height:2.5rem]')
    })

    it('drops the keys, then the labels, as the chat narrows, and brings them back', () => {
        show()
        expect(row().dataset.detail).toBe('keys')
        resizeTo(400)
        expect(row().dataset.detail).toBe('labels')
        resizeTo(300)
        expect(row().dataset.detail).toBe('icons')
        resizeTo(100)
        expect(row().dataset.detail).toBe('icons')
        resizeTo(600)
        expect(row().dataset.detail).toBe('keys')
    })

    it('says the key in a tooltip as soon as the button does not show it', () => {
        show()
        expect(hasTooltip('Copy')).toBe(false)
        resizeTo(400)
        expect(hasTooltip('Copy')).toBe(true)
        resizeTo(300)
        expect(hasTooltip('Copy')).toBe(true)
    })

    it('measures again when the chat changes width, not when the message grows', () => {
        const measured = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get')
        show()
        measured.mockClear()
        act(() => resized())
        expect(measured).not.toHaveBeenCalled()
        resizeTo(400)
        expect(measured).toHaveBeenCalled()
    })

    it('closes the tooltip of the button run from the keyboard', () => {
        const onAction = vi.fn()
        show({ onAction })
        resizeTo(400)
        act(() => action('Copy').focus())
        expect(action('Copy').dataset.state).toBe('instant-open')
        act(() => action('Copy').click())
        expect(onAction.mock.calls).toEqual([['copy']])
        expect(action('Copy').dataset.state).toBe('closed')
    })

    it('runs the action clicked, and holds back the ones that are off', () => {
        const onAction = vi.fn()
        show({ onAction, changeBlockedReason: 'Wait for the answer' })
        act(() => action('Copy').click())
        act(() => action('Delete').click())
        expect(onAction.mock.calls).toEqual([['copy']])
        expect(action('Delete').disabled).toBe(true)
        expect(action('Delete').closest('[data-slot="disabled-reason"]')).not.toBeNull()
    })
})
