// @vitest-environment happy-dom
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { useQuoteReply } = await import('./useQuoteReply')

const rootRef = createRef<HTMLDivElement>()
const ignore = () => {}
let root: Root

function Chat({ quoted }: { quoted: string }) {
    const { showSource } = useQuoteReply({ rootRef, authorOf: () => 'Nova', focusComposer: ignore, stopFollowing: ignore, conversationKey: 'c' })
    return createElement(
        'div',
        { ref: rootRef },
        createElement('div', { 'data-message-id': 'a1' }, createElement('div', { 'data-quote-text': 'assistant' }, createElement('p', null, 'First section.'), createElement('p', null, 'Second section.'))),
        createElement('button', { onClick: () => showSource({ from: 'Nova', messageId: 'a1', text: quoted }) })
    )
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    document.body.replaceChildren()
    vi.restoreAllMocks()
})

function goToSource(quoted: string) {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(ignore)
    act(() => root.render(createElement(Chat, { quoted })))
    act(() => document.querySelector('button')!.click())
    return scroll.mock.contexts as HTMLElement[]
}

describe('showSource', () => {
    // RER-2156: an answer without bubbles is one block, often taller than the chat.
    it('scrolls to the quoted passage, not to the middle of the answer that holds it', () => {
        expect(goToSource('Second section.').map(element => element.outerHTML)).toEqual(['<p>Second section.</p>'])
    })

    it('scrolls to the message when its text changed since it was quoted', () => {
        expect(goToSource('Gone.').map(element => element.dataset.quoteText)).toEqual(['assistant'])
    })
})
