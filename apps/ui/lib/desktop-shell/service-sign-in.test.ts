import type { DesktopOAuthReturn } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { desktopShell } from './client'
import { drawSignInClaim, mintConnectTicket, verifyConnectTicket } from '@/lib/oauth/mobile-ticket'
import { openSignInPage, signInThroughBrowser, signInThroughLink } from './service-sign-in'

vi.mock('./client', () => ({ desktopShell: vi.fn() }))

const START_URL = 'https://app.rerun.build/api/oauth/mobile/start?t=ticket'

const listeners = new Set<(result: DesktopOAuthReturn) => void>()
const returnTo = (result: DesktopOAuthReturn) => [...listeners].forEach((listener) => listener(result))
const comeBack = () => returnTo({ status: 'success', claim: 'row-1-claim-0000' })
const openExternal = vi.fn(async () => {
    comeBack()
    return true
})
const answer = async (url: string) => (url.endsWith('/connect') ? Response.json({ url: START_URL, returnUrl: 'rerun-desktop://oauth/callback' }) : new Response(null, { status: 204 }))
const fetchMock = vi.fn(answer)

beforeEach(() => {
    vi.clearAllMocks()
    fetchMock.mockImplementation(answer)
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
        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledOnce())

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
        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledOnce())

        answerFirst(Response.json({ url: START_URL }))

        expect(await replaced).toEqual({ ok: false, error: 'failed' })
        expect(openExternal).toHaveBeenCalledOnce()
        comeBack()
        expect(await last).toEqual({ ok: true })
    })

    it('keeps waiting for one app while another is signed in to', async () => {
        openExternal.mockResolvedValueOnce(true).mockResolvedValueOnce(true)
        const both = Promise.all([signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed'), signInThroughBrowser({ vaultItemId: 'item-2' }, 'failed')])

        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(2))
        comeBack()
        expect(await both).toEqual([{ ok: true }, { ok: true }])
    })
})

describe('signInThroughLink', () => {
    const TICKET = { agentId: '', vaultItem: 'item-1', workspaceId: 1, userId: 'user-1', desktop: 'stable' } as const
    const claims: string[] = []

    beforeEach(() => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
        claims.length = 0
        fetchMock.mockImplementation((async (url: string, init: RequestInit) => {
            if (url.endsWith('/connect')) return Response.json({ url: `https://app.rerun.build/api/oauth/mobile/start?t=${mintConnectTicket(TICKET)}` })
            claims.push(JSON.parse(String(init.body)).claim)
            return new Response(null, { status: 204 })
        }) as never)
    })

    afterEach(() => {
        vi.useRealTimers()
        vi.unstubAllEnvs()
    })

    async function copyLink(wait: NonNullable<ReturnType<typeof signInThroughLink>>) {
        const link = await wait.link()
        if (!link.ok) throw new Error(link.error)
        return link.url
    }
    const claimOf = (url: string) => drawSignInClaim(verifyConnectTicket(new URL(url).searchParams.get('t')!).jti).claim
    const signIn = (item: string) => signInThroughLink({ vaultItemId: item }, 'failed')!

    it('never opens the default browser', async () => {
        const wait = signIn('item-1')
        const url = await copyLink(wait)
        expect(openExternal).not.toHaveBeenCalled()

        returnTo({ status: 'success', claim: claimOf(url) })
        expect(await wait.finished).toEqual({ ok: true })
    })

    it('leaves the return of another sign-in to the wait it belongs to', async () => {
        const [first, second] = [signIn('item-1'), signIn('item-2')]
        const [firstUrl, secondUrl] = [await copyLink(first), await copyLink(second)]
        const [firstClaim, secondClaim] = [claimOf(firstUrl), claimOf(secondUrl)]

        returnTo({ status: 'success', claim: secondClaim })
        expect(await second.finished).toEqual({ ok: true })
        expect(claims).toEqual([secondClaim])

        returnTo({ status: 'success', claim: firstClaim })
        expect(await first.finished).toEqual({ ok: true })
        expect(claims).toEqual([secondClaim, firstClaim])
    })

    it('keeps a copied link waiting while Connect signs the same account in', async () => {
        const wait = signIn('item-1')
        const claim = claimOf(await copyLink(wait))
        openExternal.mockResolvedValueOnce(true)
        void signInThroughBrowser({ vaultItemId: 'item-1' }, 'failed')
        await vi.waitFor(() => expect(openExternal).toHaveBeenCalledOnce())

        returnTo({ status: 'success', claim })
        expect(await wait.finished).toEqual({ ok: true })
        expect(claims).toEqual([claim])
    })

    it('ends with the first link too once it was copied again', async () => {
        const wait = signIn('item-1')
        const claim = claimOf(await copyLink(wait))
        await copyLink(wait)

        returnTo({ status: 'success', claim })
        expect(await wait.finished).toEqual({ ok: true })
    })

    it('says nothing once cancelled, and claims nothing after', async () => {
        const wait = signIn('item-1')
        const claim = claimOf(await copyLink(wait))
        wait.cancel()

        expect(await wait.finished).toBeNull()
        returnTo({ status: 'success', claim })
        expect(claims).toEqual([])
    })

    it('shows the reason when the browser comes back refused', async () => {
        const wait = signIn('item-1')
        await copyLink(wait)
        returnTo({ status: 'error', message: 'Sign-in expired, please retry' })

        expect(await wait.finished).toEqual({ ok: false, error: 'Sign-in expired, please retry' })
    })

    it('waits twenty minutes, the time to paste the link then to sign in', async () => {
        vi.useFakeTimers()
        const wait = signIn('item-1')
        await copyLink(wait)
        const ended = vi.fn()
        void wait.finished.then(ended)

        await vi.advanceTimersByTimeAsync(19 * 60_000)
        expect(ended).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(60_000)
        expect(ended).toHaveBeenCalledWith({ ok: false, error: 'failed' })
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
