// @vitest-environment happy-dom
import type { DesktopOAuthReturn } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { PendingLink } from '@/components/services/connect-link/connect-link'

const listeners = vi.hoisted(() => new Set<(result: DesktopOAuthReturn) => void>())
const refresh = vi.hoisted(() => ({ statuses: vi.fn(), connectors: vi.fn() }))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({ name: 'Rerun' }) }))
vi.mock('@/hooks/useMcpServerStatuses', () => ({ refreshMcpServerStatuses: refresh.statuses }))
vi.mock('@/hooks/useConnectorServices', () => ({ invalidateConnectorServices: refresh.connectors }))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/lib/desktop-shell/client', () => ({
    desktopShell: () => ({
        links: { openExternal: vi.fn() },
        oauth: {
            onReturn: (cb: (result: DesktopOAuthReturn) => void) => {
                listeners.add(cb)
                return () => listeners.delete(cb)
            },
        },
    }),
}))

const { McpOAuthAuthorize } = await import('./McpOAuthAuthorize')
const { usePaidAppsStore } = await import('@/stores/paid-apps.store')

MotionGlobalConfig.skipAnimations = true

const LINK = `https://app.rerun.build/api/oauth/mobile/start?t=${btoa(JSON.stringify({ jti: 'row-1-' }))}.signature`

let container: HTMLDivElement
let root: Root
let answerDiscovery: () => void
const calls: string[] = []

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    listeners.clear()
    calls.length = 0
    const discovered = new Promise<void>(resolve => {
        answerDiscovery = resolve
    })
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
            const path = String(input)
            calls.push(path)
            if (path.endsWith('/discover')) {
                await discovered
                return Response.json({ metadata: {}, clientInfo: null })
            }
            return path.endsWith('/connect') ? Response.json({ url: LINK }) : new Response(null, { status: 204 })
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
})

function copiedLink(): PendingLink {
    const dropping = new AbortController()
    return { url: Promise.resolve(LINK), fill: vi.fn(), drop: () => dropping.abort(), dropped: dropping.signal }
}

const button = (label: string) => [...container.querySelectorAll('button')].find(b => b.textContent === label)
const discover = () => act(async () => answerDiscovery())

// In StrictMode, as the app runs in development: the effects of the first mount are undone, then redone.
const render = (pendingLink: PendingLink, onAuthorized = vi.fn(), vaultItemId?: string) =>
    act(async () =>
        root.render(createElement(StrictMode, null, createElement(McpOAuthAuthorize, { url: 'https://mcp.acme.test/mcp', agentId: 'argus', serverName: 'acme', service: { name: 'Acme', icon: null }, autoStart: true, pendingPopup: null, pendingLink, onAuthorized, vaultItemId }))),
    )

describe('McpOAuthAuthorize, the sign-in link (RER-1936)', () => {
    it('gives up on Cancel while the server is still being looked up', async () => {
        await render(copiedLink())
        expect(container.textContent).toContain('Getting the link')

        await act(async () => button('Cancel')!.click())
        expect(container.textContent).not.toContain('Getting the link')

        await discover()
        expect(button('Connect')).toBeDefined()
        expect(calls.some(path => path.endsWith('/connect'))).toBe(false)
        expect(listeners.size).toBe(0)
    })

    it('ends on the screen that waits for it', async () => {
        const onAuthorized = vi.fn()
        await render(copiedLink(), onAuthorized)
        await discover()
        expect(container.textContent).toContain('Paste the link in any browser')

        await act(async () => [...listeners].forEach(listener => listener({ status: 'success', claim: 'row-1-secret' })))
        expect(onAuthorized).toHaveBeenCalledOnce()
    })

    it('offers a new link next to Retry once the link has expired', async () => {
        await render(copiedLink())
        await discover()
        await act(async () => [...listeners].forEach(listener => listener({ status: 'error', message: 'Sign-in expired, please retry' })))

        expect(button('Retry')).toBeDefined()
        expect(container.querySelector('[aria-label="More ways to connect"]')).not.toBeNull()
    })

    it('keeps Retry alone while the server itself does not answer', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ code: 'internal' }, { status: 502 })))
        await render(copiedLink())

        expect(button('Retry')).toBeDefined()
        expect(container.querySelector('[aria-label="More ways to connect"]')).toBeNull()
    })

    it('connects the server without a word to a screen that is gone, and refreshes what shows its status', async () => {
        const onAuthorized = vi.fn()
        await render(copiedLink(), onAuthorized)
        await discover()
        await act(async () => root.render(null))

        await act(async () => [...listeners].forEach(listener => listener({ status: 'success', claim: 'row-1-secret' })))
        expect(calls).toContain('/api/v1/agents/argus/mcp/acme/authorized')
        expect(onAuthorized).not.toHaveBeenCalled()
        expect(refresh.statuses).toHaveBeenCalledWith('argus')
        expect(refresh.connectors).toHaveBeenCalledWith('argus')
    })

    it('has the open Vault read its list again once an entry left behind is connected', async () => {
        const onAuthorized = vi.fn()
        const revision = usePaidAppsStore.getState().revision
        await render(copiedLink(), onAuthorized, 'item-1')
        await discover()
        await act(async () => root.render(null))

        await act(async () => [...listeners].forEach(listener => listener({ status: 'success', claim: 'row-1-secret' })))
        expect(calls).toContain('/api/vault/item-1/authorized')
        expect(onAuthorized).not.toHaveBeenCalled()
        expect(usePaidAppsStore.getState().revision).toBe(revision + 1)
    })
})
