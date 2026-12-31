// @vitest-environment happy-dom
import type { DesktopOAuthReturn } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthMethodSummary } from '@/lib/services/types'

const driver = vi.hoisted(() => ({ install: vi.fn(), markAuthorized: vi.fn() }))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/components/services/service-setup-driver', () => ({ useServiceSetupDriver: () => driver }))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({ name: 'Rerun' }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/desktop-shell/client', () => ({ desktopShell: () => shell }))

const { ServiceConfigForm } = await import('./ServiceConfigForm')

const COMPOSIO: AuthMethodSummary = { id: 'composio', label: 'Sign in', kind: 'composio', recommended: true, inputs: [], requiresSecrets: false }
const SIGN_IN = { ok: true, result: { status: 'needs_auth', key: 'gmail', composio: { toolkit: 'gmail', serverName: 'gmail' } } }

const listeners = new Set<(result: DesktopOAuthReturn) => void>()
const openExternal = vi.fn()
const desktop = {
    links: { openExternal },
    oauth: {
        onReturn: (cb: (result: DesktopOAuthReturn) => void) => {
            listeners.add(cb)
            return () => listeners.delete(cb)
        },
    },
}
let shell: typeof desktop | null

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root
let links: number
const calls: string[] = []
const copied: string[] = []

const urlOf = (n: number) => `https://app.rerun.build/api/oauth/mobile/start?t=${btoa(JSON.stringify({ jti: `row-${n}-` }))}.signature`

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    listeners.clear()
    calls.length = 0
    copied.length = 0
    links = 0
    shell = desktop
    driver.install.mockImplementation(async () => {
        calls.push('install')
        return SIGN_IN
    })
    vi.stubGlobal('ClipboardItem', undefined)
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(async text => void copied.push(text))
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
            const path = String(input)
            calls.push(path)
            return path.endsWith('/connect') ? Response.json({ url: urlOf(++links) }) : new Response(null, { status: 204 })
        }),
    )
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const button = (label: string) => [...container.querySelectorAll('button')].find(b => b.textContent === label || b.getAttribute('aria-label') === label)
const render = (onInstalled = vi.fn(), cancelable?: boolean) => act(async () => root.render(createElement(ServiceConfigForm, { agentId: 'argus', slug: 'gmail', name: 'Gmail', authMethods: [COMPOSIO], onInstalled, cancelable })))

async function copyLink() {
    await act(async () => {
        button('More ways to connect')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
    await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click())
}
const comeBack = (claim: string) => act(async () => [...listeners].forEach(listener => listener({ status: 'success', claim })))

describe('ServiceConfigForm, the sign-in link (RER-1936)', () => {
    it('installs the app, copies its link without opening a browser, then ends connected', async () => {
        const onInstalled = vi.fn()
        await render(onInstalled)
        await copyLink()

        expect(calls).toEqual(['install', '/api/v1/agents/argus/services/gmail/connect'])
        expect(copied).toEqual([urlOf(1)])
        expect(openExternal).not.toHaveBeenCalled()
        expect(container.textContent).toContain('Paste the link in any browser')

        await comeBack('row-1-secret')
        expect(calls).toContain('/api/v1/agents/argus/services/gmail/authorized')
        expect(onInstalled).toHaveBeenCalled()
    })

    it('copies another link from the wait, and comes back to Connect on Cancel', async () => {
        await render()
        await copyLink()
        await act(async () => button('Copy sign-in link')!.click())
        expect(copied).toEqual([urlOf(1), urlOf(2)])

        await act(async () => button('Cancel')!.click())
        expect(container.textContent).not.toContain('Paste the link in any browser')
        expect(button('More ways to connect')).toBeDefined()
        expect(listeners.size).toBe(0)
    })

    it('leaves the Cancel to the card around it', async () => {
        await render(vi.fn(), false)
        await copyLink()

        expect(container.textContent).toContain('Paste the link in any browser')
        expect(button('Cancel')).toBeUndefined()
    })

    it('connects the app without a word to a card that is gone', async () => {
        const onInstalled = vi.fn()
        await render(onInstalled)
        await copyLink()
        await act(async () => root.render(null))

        await comeBack('row-1-secret')
        expect(calls).toContain('/api/v1/agents/argus/services/gmail/authorized')
        expect(onInstalled).not.toHaveBeenCalled()
    })

    it('copies nothing and says why when the app cannot be installed', async () => {
        driver.install.mockResolvedValue({ ok: false, error: 'The engine is offline.' })
        await render()
        await copyLink()

        expect(copied).toEqual([])
        expect(container.textContent).toContain('The engine is offline.')
        expect(container.textContent).not.toContain('Getting the link')
        expect(button('More ways to connect')).toBeDefined()
    })

    it('keeps a plain Connect on the web', async () => {
        shell = null
        await render()

        expect(button('Connect')).toBeDefined()
        expect(button('More ways to connect')).toBeUndefined()
    })
})
