// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DisplayPreferencesBootstrap } from '@/components/layout/DisplayPreferencesBootstrap'
import { setChatWidth, useChatWidth } from '@/lib/chat/chat-width'
import { CHAT_WIDTH_ATTRIBUTE, CHAT_WIDTH_STORAGE_KEY } from '@/lib/chat/chat-width-keys'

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
    return createElement('output', null, useChatWidth())
}

const appliedWidth = () => document.documentElement.getAttribute(CHAT_WIDTH_ATTRIBUTE)
const option = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Chat width"] [role="radio"]')].find(button => button.textContent === label)!

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.documentElement.removeAttribute(CHAT_WIDTH_ATTRIBUTE)
    localStorage.clear()
})

describe('setChatWidth', () => {
    it('keeps the width on the device and forgets it when back to default', () => {
        setChatWidth('wide')
        expect(appliedWidth()).toBe('wide')
        expect(localStorage.getItem(CHAT_WIDTH_STORAGE_KEY)).toBe('wide')
        setChatWidth('default')
        expect(appliedWidth()).toBeNull()
        expect(localStorage.getItem(CHAT_WIDTH_STORAGE_KEY)).toBeNull()
    })

    it('is read back by useChatWidth as soon as it changes', async () => {
        await render(createElement(Probe))
        expect(container.textContent).toBe('default')
        await act(async () => setChatWidth('full'))
        expect(container.textContent).toBe('full')
    })

    it('follows the choice made in another tab', () => {
        localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, 'full')
        window.dispatchEvent(new StorageEvent('storage', { key: CHAT_WIDTH_STORAGE_KEY, newValue: 'full' }))
        expect(appliedWidth()).toBe('full')
        localStorage.removeItem(CHAT_WIDTH_STORAGE_KEY)
        window.dispatchEvent(new StorageEvent('storage', { key: CHAT_WIDTH_STORAGE_KEY, newValue: null }))
        expect(appliedWidth()).toBeNull()
    })
})

describe('DisplayPreferencesBootstrap', () => {
    const runScript = () => {
        const markup = renderToStaticMarkup(createElement(DisplayPreferencesBootstrap))
        new Function(markup.replace(/^<script>|<\/script>$/g, ''))()
    }

    it('puts the saved width back on <html> before React runs', () => {
        localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, 'wide')
        runScript()
        expect(appliedWidth()).toBe('wide')
    })

    it('ignores a value it does not know', () => {
        localStorage.setItem(CHAT_WIDTH_STORAGE_KEY, 'huge')
        runScript()
        expect(appliedWidth()).toBeNull()
    })
})

describe('DisplayPanel', () => {
    it('shows the width in use and changes it at once, on this device only', async () => {
        await render(createElement(TooltipProvider, null, createElement(DisplayPanel)))
        expect(option('Default').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('Wide').click())
        expect(appliedWidth()).toBe('wide')
        expect(localStorage.getItem(CHAT_WIDTH_STORAGE_KEY)).toBe('wide')
        expect(option('Wide').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('Full').click())
        expect(appliedWidth()).toBe('full')
        await act(async () => option('Default').click())
        expect(appliedWidth()).toBeNull()
    })
})
