// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DisplayPreferencesBootstrap } from '@/components/layout/DisplayPreferencesBootstrap'
import { setChatTextSize, useChatTextSize } from '@/lib/chat/chat-text-size'
import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY } from '@/lib/chat/chat-text-size-keys'
import { readEnterKey } from '@/lib/chat/enter-key'

vi.mock('@/components/workspace-view/WorkspaceViewProvider', () => ({ useWorkspaceView: () => ({ view: 'board' }) }))
vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})

const { DisplayPanel } = await import('@/components/account/DisplayPanel')
const { TooltipProvider } = await import('@/components/ui/tooltip')

let container: HTMLDivElement
let root: Root

async function render(element: React.ReactElement) {
    await act(async () => root.render(element))
}

function Probe() {
    return createElement('output', null, useChatTextSize())
}

const appliedSize = () => document.documentElement.getAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)
const option = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Chat text size"] [role="radio"]')].find(button => button.textContent === label)!

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.documentElement.removeAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)
    localStorage.clear()
})

describe('setChatTextSize', () => {
    it('keeps the size on the device and forgets it when back to default', () => {
        setChatTextSize('large')
        expect(appliedSize()).toBe('large')
        expect(localStorage.getItem(CHAT_TEXT_SIZE_STORAGE_KEY)).toBe('large')
        setChatTextSize('default')
        expect(appliedSize()).toBeNull()
        expect(localStorage.getItem(CHAT_TEXT_SIZE_STORAGE_KEY)).toBeNull()
    })

    it('is read back by useChatTextSize as soon as it changes', async () => {
        await render(createElement(Probe))
        expect(container.textContent).toBe('default')
        await act(async () => setChatTextSize('small'))
        expect(container.textContent).toBe('small')
    })

    it('follows the choice made in another tab', () => {
        localStorage.setItem(CHAT_TEXT_SIZE_STORAGE_KEY, 'large')
        window.dispatchEvent(new StorageEvent('storage', { key: CHAT_TEXT_SIZE_STORAGE_KEY, newValue: 'large' }))
        expect(appliedSize()).toBe('large')
        localStorage.removeItem(CHAT_TEXT_SIZE_STORAGE_KEY)
        window.dispatchEvent(new StorageEvent('storage', { key: CHAT_TEXT_SIZE_STORAGE_KEY, newValue: null }))
        expect(appliedSize()).toBeNull()
    })
})

describe('DisplayPreferencesBootstrap', () => {
    const runScript = () => {
        const markup = renderToStaticMarkup(createElement(DisplayPreferencesBootstrap))
        new Function(markup.replace(/^<script>|<\/script>$/g, ''))()
    }

    it('puts the saved size back on <html> before React runs', () => {
        localStorage.setItem(CHAT_TEXT_SIZE_STORAGE_KEY, 'large')
        runScript()
        expect(appliedSize()).toBe('large')
    })

    it('ignores a value it does not know', () => {
        localStorage.setItem(CHAT_TEXT_SIZE_STORAGE_KEY, 'huge')
        runScript()
        expect(appliedSize()).toBeNull()
    })
})

describe('DisplayPanel', () => {
    it('shows the size in use and changes it at once, on this device only', async () => {
        await render(createElement(TooltipProvider, null, createElement(DisplayPanel)))
        expect(container.textContent).toContain('Theme')
        expect(container.textContent).toContain('Chat text size')
        expect(container.textContent).toContain('Reduce motion')
        expect(option('Default').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('Large').click())
        expect(appliedSize()).toBe('large')
        expect(localStorage.getItem(CHAT_TEXT_SIZE_STORAGE_KEY)).toBe('large')
        expect(option('Large').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('Default').click())
        expect(appliedSize()).toBeNull()
    })

    it('switches Enter between sending and a new line, and says which key does the other', async () => {
        await render(createElement(TooltipProvider, null, createElement(DisplayPanel)))
        const enterOption = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Enter key"] [role="radio"]')].find(button => button.textContent === label)!
        expect(enterOption('Send').getAttribute('aria-checked')).toBe('true')
        expect(container.textContent).toContain('Shift + Enter for a new line')
        await act(async () => enterOption('New line').click())
        expect(readEnterKey()).toBe('newline')
        expect(container.textContent).toMatch(/(⌘|Ctrl) \+ Enter sends/)
        await act(async () => enterOption('Send').click())
        expect(readEnterKey()).toBe('send')
    })
})
