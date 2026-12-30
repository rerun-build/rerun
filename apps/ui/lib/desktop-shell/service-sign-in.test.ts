import type { DesktopOAuthReturn } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { desktopShell } from './client'
import { openSignInPage, signInThroughBrowser } from './service-sign-in'

vi.mock('./client', () => ({ desktopShell: vi.fn() }))

const START_URL = 'https://app.rerun.build/api/oauth/mobile/start?t=ticket'

const listeners = new Set<(result: DesktopOAuthReturn) => void>()
const comeBack = () => [...listeners].forEach(listener => listener({ status: 'success', claim: 'row-1-claim-0000' }))
const openExternal = vi.fn(async () => {
    comeBack()
    return true
})
const fetchMock = vi.fn(async (url: string) => (url.endsWith('/connect') ? Response.json({ url: START_URL, returnUrl: 'rerun-desktop://oauth/callback' }) : new Response(null, { status: 204 })))

beforeEach(() => {
    vi.clearAllMocks()
    listeners.clear()
    vi.stubGlobal('fetch', fetchMock)
    vi.mocked(desktopShell).mockReturnValue({
        links: { openExternal },
        oauth: {
            onReturn: (cb: (result: DesktopOAuthReturn) => void) => {
                listeners.add(cb)
                return () => void listeners.delete(cb)
            },
        },
    } as never)
})

afterEach(() => vi.unstubAllGlobals())

describe('signInThroughBrowser', () => {
    it('signs a Vault entry in through the system browser, then claims the token for the entry', async () => {
        const result = await signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')

        expect(result).toEqual({ ok: true })
        expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/vault/item-1/connect', { method: 'POST' })
        expect(openExternal).toHaveBeenCalledWith(START_URL)
        expect(fetchMock).toHaveBeenNthCalledWith(2, '/api/vault/item-1/authorized', expect.objectContaining({ method: 'POST', body: JSON.stringify({ claim: 'row-1-claim-0000' }) }))
    })

    it("keeps a coworker's server on its own routes", async () => {
        await signInThroughBrowser({ agentId: 'agent-1', server: 'notion' }, 'failed')

        expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/v1/agents/agent-1/mcp/notion/connect', { method: 'POST' })
    })

    it('leaves the return to the last attempt when the one before was abandoned in the browser', async () => {
        openExternal.mockResolvedValueOnce(true)
        const abandoned = signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')
        await vi.waitFor(() => expect(listeners.size).toBe(1))

        const again = signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')

        expect(await again).toEqual({ ok: true })
        expect(await abandoned).toEqual({ ok: false, error: 'failed' })
        expect(fetchMock.mock.calls.filter(([url]) => url === '/api/vault/item-1/authorized')).toHaveLength(1)
    })

    it('opens no page for an attempt replaced before its link came', async () => {
        let answerFirst: (response: Response) => void = () => {}
        fetchMock.mockImplementationOnce(() => new Promise(resolve => (answerFirst = resolve)))
        openExternal.mockResolvedValueOnce(true)
        const replaced = signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')
        const last = signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')
        await vi.waitFor(() => expect(listeners.size).toBe(1))

        answerFirst(Response.json({ url: START_URL }))

        expect(await replaced).toEqual({ ok: false, error: 'failed' })
        expect(openExternal).toHaveBeenCalledOnce()
        comeBack()
        expect(await last).toEqual({ ok: true })
    })

    it('keeps waiting for one app while another is signed in to', async () => {
        openExternal.mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        const both = Promise.all([signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed'), signInThroughBrowser({ vaultItemId: 'item-2' }, 'failed')])

        await vi.waitFor(() => expect(listeners.size).toBe(2))
        comeBack()
        expect(await both).toEqual([{ ok: true }, { ok: true }])
    })
})

describe('openSignInPage', () => {
    it('sends a provider sign-in to the system browser in the desktop app, even when links stay in Rerun', () => {
        const open = vi.fn()
        vi.stubGlobal('window', { open })
        openSignInPage('https://claude.ai/oauth/authorize?state=1')

        expect(desktopShell).toHaveBeenCalledWith('links')
        expect(openExternal).toHaveBeenCalledWith('https://claude.ai/oauth/authorize?state=1')
        expect(open).not.toHaveBeenCalled()
    })

    it('opens a new tab outside the desktop app', () => {
        vi.mocked(desktopShell).mockReturnValue(null)
        const open = vi.fn()
        vi.stubGlobal('window', { open })
        openSignInPage('https://auth.openai.com/codex/device')

        expect(open).toHaveBeenCalledWith('https://auth.openai.com/codex/device', '_blank', 'noopener,noreferrer')
        expect(openExternal).not.toHaveBeenCalled()
    })
})
