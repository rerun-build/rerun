// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DisplayPreferencesBootstrap } from '@/components/layout/DisplayPreferencesBootstrap'
import { setAppFont, useAppFont } from '@/lib/app-font'
import { APP_FONT_ATTRIBUTE, APP_FONT_STORAGE_KEY } from '@/lib/app-font-keys'
import { CHAT_TEXT_SIZE_ATTRIBUTE, CHAT_TEXT_SIZE_STORAGE_KEY } from '@/lib/chat/chat-text-size-keys'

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

const appliedFont = () => document.documentElement.getAttribute(APP_FONT_ATTRIBUTE)
const option = (label: string) => [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Font"] [role="radio"]')].find(button => button.textContent === label)!

function Probe() {
    return createElement('output', null, useAppFont())
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    document.documentElement.removeAttribute(APP_FONT_ATTRIBUTE)
    document.documentElement.removeAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)
    localStorage.clear()
})

describe('setAppFont', () => {
    it('keeps the font on the device and forgets it when back to default', () => {
        setAppFont('serif')
        expect(appliedFont()).toBe('serif')
        expect(localStorage.getItem(APP_FONT_STORAGE_KEY)).toBe('serif')
        setAppFont('default')
        expect(appliedFont()).toBeNull()
        expect(localStorage.getItem(APP_FONT_STORAGE_KEY)).toBeNull()
    })

    it('is read back by useAppFont as soon as it changes', async () => {
        await act(async () => root.render(createElement(Probe)))
        expect(container.textContent).toBe('default')
        await act(async () => setAppFont('system'))
        expect(container.textContent).toBe('system')
    })

    it('follows the choice made in another window', () => {
        localStorage.setItem(APP_FONT_STORAGE_KEY, 'serif')
        window.dispatchEvent(new StorageEvent('storage', { key: APP_FONT_STORAGE_KEY, newValue: 'serif' }))
        expect(appliedFont()).toBe('serif')
    })
})

describe('DisplayPreferencesBootstrap', () => {
    it('puts the saved font and chat text size back on <html> before React runs, and ignores an unknown font', () => {
        localStorage.setItem(APP_FONT_STORAGE_KEY, 'serif')
        localStorage.setItem(CHAT_TEXT_SIZE_STORAGE_KEY, 'small')
        const runScript = () => new Function(renderToStaticMarkup(createElement(DisplayPreferencesBootstrap)).replace(/^<script>|<\/script>$/g, ''))()
        runScript()
        expect(appliedFont()).toBe('serif')
        expect(document.documentElement.getAttribute(CHAT_TEXT_SIZE_ATTRIBUTE)).toBe('small')
        document.documentElement.removeAttribute(APP_FONT_ATTRIBUTE)
        localStorage.setItem(APP_FONT_STORAGE_KEY, 'comic')
        runScript()
        expect(appliedFont()).toBeNull()
    })
})

describe('DisplayPanel', () => {
    it('changes the font of the app at once, on this device only', async () => {
        await act(async () => root.render(createElement(TooltipProvider, null, createElement(DisplayPanel))))
        expect(option('Default').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('Serif').click())
        expect(appliedFont()).toBe('serif')
        expect(localStorage.getItem(APP_FONT_STORAGE_KEY)).toBe('serif')
        expect(option('Serif').getAttribute('aria-checked')).toBe('true')
        await act(async () => option('System').click())
        expect(appliedFont()).toBe('system')
        await act(async () => option('Default').click())
        expect(appliedFont()).toBeNull()
    })
})
