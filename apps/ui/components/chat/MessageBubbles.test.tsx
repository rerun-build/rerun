// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setAnswerBubbles } from '@/lib/chat/answer-bubbles'

vi.mock('@/components/workspace-view/WorkspaceViewProvider', () => ({ useWorkspaceView: () => ({ view: 'board' }) }))
vi.mock('@/components/chat/AgentWorkspaceMessage', () => ({ AgentWorkspaceMessage: ({ children }: { children: string }) => createElement('p', null, children) }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { MessageBubbles } = await import('./MessageBubbles')
const { DisplayPanel } = await import('@/components/account/DisplayPanel')
const { TooltipProvider } = await import('@/components/ui/tooltip')

const REPORT = 'Here it is.\n\n## Links\n\nUp since October.\n\n| City | Links |\n| --- | --- |\n| Lyon | 212 |'

let container: HTMLDivElement
let root: Root

const render = (element: React.ReactElement) => act(async () => root.render(element))
const answer = (markdown: string) => render(createElement(MessageBubbles, null, markdown))
const bubbles = () => container.querySelectorAll('[data-bubble-frame]')
const pages = () => container.querySelectorAll('[data-answer-layout="page"]')

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    localStorage.clear()
})

describe('MessageBubbles', () => {
    it('draws one bubble per section and a frame per table by default', async () => {
        await answer(REPORT)
        expect([...bubbles()].map(bubble => bubble.getAttribute('data-bubble-frame'))).toEqual(['bubble', 'bubble', 'bare'])
        expect(pages()).toHaveLength(0)
    })

    it.each(['OK', REPORT])('writes the whole answer on the page, in one quotable piece, once the bubbles are off', async markdown => {
        await answer(markdown)
        await act(async () => setAnswerBubbles(false))
        expect(bubbles()).toHaveLength(0)
        expect(pages()).toHaveLength(1)
        expect(pages()[0].textContent).toBe(markdown)
        expect(pages()[0].getAttribute('data-quote-text')).toBe('assistant')
        await act(async () => setAnswerBubbles(true))
        expect(pages()).toHaveLength(0)
    })
})

describe('the Bubbles row of Display', () => {
    it('is on by default and keeps the choice on this device', async () => {
        await render(createElement(TooltipProvider, null, createElement(DisplayPanel)))
        const toggle = [...container.querySelectorAll<HTMLButtonElement>('[role="switch"]')].find(control => document.getElementById(control.getAttribute('aria-labelledby')!)?.textContent === 'Bubbles')!
        expect(toggle.getAttribute('aria-checked')).toBe('true')
        await act(async () => toggle.click())
        expect(toggle.getAttribute('aria-checked')).toBe('false')
        expect(localStorage.getItem('rerun:answer-bubbles')).toBe('off')
        await act(async () => toggle.click())
        expect(localStorage.getItem('rerun:answer-bubbles')).toBeNull()
    })
})
