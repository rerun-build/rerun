// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CustomMcpLiveStatus } from '@/lib/services/types'

// RER-401: the card answered "connected" on a status probed before the token expired, and the agent
// went straight back to "needs sign-in". It now offers Continue only on a probe made since it opened.

const shell = vi.hoisted(() => ({ desktop: false }))
vi.mock('@rerun/ui', () => ({ BorderBeam: () => null }))
vi.mock('@/components/agent/McpOAuthAuthorize', () => ({
    McpOAuthAuthorize: ({ serverName, vaultItemId, pendingLink, onAuthorized }: { serverName: string; vaultItemId?: string; pendingLink?: unknown; onAuthorized: () => void }) =>
        createElement('button', { 'data-authorizing': serverName, 'data-vault': vaultItemId, 'data-by-link': pendingLink ? 'yes' : 'no', onClick: onAuthorized }),
}))
const markVaultEntryAuthorizedAction = vi.hoisted(() => vi.fn(async (_id: string): Promise<{ ok: boolean; error?: string }> => ({ ok: true })))
const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', () => ({ toast: { error: toastError } }))
vi.mock('@/app/api/_actions/vault.actions', () => ({ markVaultEntryAuthorizedAction }))
vi.mock('@/components/services/sign-in-popup', () => ({ openPendingSignInPopup: () => null }))
vi.mock('@/components/services/CustomMcpStatusBadge', () => ({ CustomMcpStatusBadge: () => null }))
vi.mock('@/lib/desktop-shell/service-sign-in', () => ({ desktopServiceSignInAvailable: () => shell.desktop }))
vi.mock('@/components/ui/icon', () => ({ Icon: () => null }))
vi.mock('@/hooks/useConnectorServices', () => ({
    invalidateConnectorServices: vi.fn(),
    useConnectorServices: () => ({ map: new Map(), needsConfig: false, loaded: true, custom: [{ name: 'BrowserAct', signInUrl: 'https://mcp.browseract.test/mcp' }] }),
}))

const { McpSignInBlock } = await import('./McpSignInBlock')
const { refreshMcpServerStatuses } = await import('@/hooks/useMcpServerStatuses')

MotionGlobalConfig.skipAnimations = true

const originalFetch = globalThis.fetch
let liveStatus: CustomMcpLiveStatus
let probes = 0
let vaultEntry: unknown = null
let container: HTMLDivElement
let root: Root

const flush = () => act(async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve()
})

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    probes = 0
    shell.desktop = false
    vaultEntry = null
    globalThis.fetch = vi.fn(async (input: string) => {
        if (input.includes('/mcp-sign-in?')) return Response.json({ entry: vaultEntry })
        probes++
        return Response.json({ servers: [{ name: 'BrowserAct', status: liveStatus, toolCount: liveStatus === 'connected' ? 3 : 0 }] })
    }) as unknown as typeof fetch
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    globalThis.fetch = originalFetch
})

async function openCard(agentId: string, onDone = vi.fn()) {
    act(() => root.render(createElement(McpSignInBlock, { agentId, name: 'BrowserAct', onDone, onSkip: vi.fn() })))
    await flush()
    return onDone
}

const VAULT_ENTRY = { server: { name: 'BrowserAct', displayName: 'Browser Act', transport: 'http', host: 'mcp.browseract.test', icon: null, signInUrl: 'https://mcp.browseract.test/mcp' }, status: 'needs_auth', vaultItemId: 'vlt_1' }

async function signInFromTheVault() {
    const connect = [...container.querySelectorAll('button')].find(button => button.textContent === 'Connect')
    act(() => connect?.click())
    const authorize = container.querySelector<HTMLButtonElement>('[data-vault="vlt_1"]')
    expect(authorize).not.toBeNull()
    await act(async () => authorize?.click())
}

async function copySignInLink() {
    await act(async () => {
        container.querySelector('button[aria-label="More ways to connect"]')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' }))
    })
    await act(async () => document.querySelector<HTMLElement>('[role="menuitem"]')!.click())
}

const buttonLabels = () => [...container.querySelectorAll('button')].map(button => button.textContent)

describe('McpSignInBlock', () => {
    it('asks to connect again when the status read earlier in the page no longer holds', async () => {
        liveStatus = 'connected'
        refreshMcpServerStatuses('agent-stale')
        await flush()
        liveStatus = 'needs_auth'

        await openCard('agent-stale')

        expect(probes).toBe(2)
        expect(buttonLabels()).toContain('Connect')
        expect(buttonLabels()).not.toContain('Continue')
    })

    it('offers to continue once a probe made since it opened says connected', async () => {
        liveStatus = 'connected'
        const onDone = await openCard('agent-fresh')

        expect(probes).toBe(1)
        const proceed = [...container.querySelectorAll('button')].find(button => button.textContent === 'Continue')
        act(() => proceed?.click())
        expect(onDone).toHaveBeenCalledWith('MCP sign-in result:\n- BrowserAct: connected\n\nIts tools are available now. Please continue.')
    })

    // RER-1663: ByDesign answered with the stored token while its tools refused the account, and the card
    // only offered Continue, so no sign-in ever replaced that token.
    it('signs in again to a server that answers, instead of only continuing on the old token', async () => {
        liveStatus = 'connected'
        const onDone = await openCard('agent-answers')

        const again = [...container.querySelectorAll('button')].find(button => button.textContent === 'Sign in again')
        act(() => again?.click())

        expect(container.querySelector('[data-authorizing="BrowserAct"]')).not.toBeNull()
        expect(onDone).not.toHaveBeenCalled()
    })

    // RER-1954: a server kept in the Vault was unknown to the card, whose Connect stayed disabled.
    it('signs in an entry of the Vault, records it there, then answers the coworker', async () => {
        liveStatus = 'needs_auth'
        vaultEntry = VAULT_ENTRY
        const onDone = await openCard('agent-vault')
        expect(container.textContent).toContain('Browser Act')

        await signInFromTheVault()

        expect(markVaultEntryAuthorizedAction).toHaveBeenCalledWith('vlt_1')
        expect(onDone).toHaveBeenCalledTimes(1)
    })

    // The verification of RER-1954: Cancel shows up under the pointer, and closed the window just opened.
    it('keeps the sign-in open on a double click on Connect, and still cancels on a click of its own', async () => {
        liveStatus = 'needs_auth'
        vaultEntry = VAULT_ENTRY
        await openCard('agent-double-click')
        const press = (label: string, detail: number) => act(() => {
            const button = [...container.querySelectorAll('button')].find(candidate => candidate.textContent === label)
            button?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }))
        })

        press('Connect', 1)
        press('Cancel', 2)
        expect(container.querySelector('[data-vault="vlt_1"]')).not.toBeNull()

        press('Cancel', 1)
        expect(container.querySelector('[data-vault="vlt_1"]')).toBeNull()
        expect(buttonLabels()).toContain('Connect')
    })

    it('says why the Vault refused the sign-in and offers Connect again, without telling the coworker it is signed in', async () => {
        liveStatus = 'needs_auth'
        vaultEntry = VAULT_ENTRY
        markVaultEntryAuthorizedAction.mockResolvedValueOnce({ ok: false, error: 'The machine did not answer' })
        const onDone = await openCard('agent-vault-refused')

        await signInFromTheVault()

        expect(toastError).toHaveBeenCalledWith('The machine did not answer')
        expect(onDone).not.toHaveBeenCalled()
        expect(buttonLabels()).toContain('Connect')
    })

    it('signs in through a copied link in the desktop app, and drops the link on Cancel', async () => {
        shell.desktop = true
        liveStatus = 'needs_auth'
        await openCard('agent-link')

        await copySignInLink()
        expect(container.querySelector('[data-by-link="yes"]')).not.toBeNull()

        await act(async () => [...container.querySelectorAll('button')].find(button => button.textContent === 'Cancel')!.click())
        expect(container.querySelector('[data-authorizing]')).toBeNull()
        expect(buttonLabels()).toContain('Connect')
    })

    it('signs an entry of the Vault in through a copied link too', async () => {
        shell.desktop = true
        liveStatus = 'needs_auth'
        vaultEntry = VAULT_ENTRY
        await openCard('agent-vault-link')

        await copySignInLink()

        expect(container.querySelector('[data-vault="vlt_1"][data-by-link="yes"]')).not.toBeNull()
    })

    it('keeps a plain Connect on the web', async () => {
        liveStatus = 'needs_auth'
        await openCard('agent-web')

        expect(buttonLabels()).toContain('Connect')
        expect(container.querySelector('button[aria-label="More ways to connect"]')).toBeNull()
    })
})
