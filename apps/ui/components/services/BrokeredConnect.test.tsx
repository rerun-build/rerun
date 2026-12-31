// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/lib/desktop-shell/client', () => ({ desktopShell: () => null }))

const { ComposioConnect } = await import('./ComposioConnect')
const { ManagedConnect } = await import('./ManagedConnect')

const SERVICE = { name: 'Gmail', icon: null }
const AUTHORIZATION_URL = 'https://provider.test/authorize'
const onAuthorized = vi.fn()

type Account = { agentId: string; instanceKey: string; vaultItemId?: string; autoStart?: boolean; pendingPopup?: Window | null }
const COWORKER: Account = { agentId: 'argus', instanceKey: 'gmail@2' }
const VAULT: Account = { agentId: '', instanceKey: 'item-1', vaultItemId: 'item-1' }

const FLOWS = [
    {
        name: 'ComposioConnect',
        element: (account: Account) => createElement(ComposioConnect, { ...account, service: SERVICE, onAuthorized }),
        path: '/api/oauth/composio/start',
        body: { agentId: 'argus', key: 'gmail@2' },
        channel: 'composio-oauth',
        accountField: 'accountLabel',
        startError: 'Failed to start the connection',
        secureNotice: true,
    },
    {
        name: 'ManagedConnect',
        element: (account: Account) => createElement(ManagedConnect, { ...account, provider: 'typeform', serverName: 'typeform_2', service: SERVICE, onAuthorized }),
        path: '/api/oauth/managed/typeform/start',
        body: { agentId: 'argus', key: 'gmail@2', serverName: 'typeform_2' },
        channel: 'managed-oauth',
        accountField: 'email',
        startError: 'Failed to start OAuth',
        secureNotice: false,
    },
]

let container: HTMLDivElement
let root: Root
let popup: { closed: boolean; close: ReturnType<typeof vi.fn>; focus: () => void; location: { replace: ReturnType<typeof vi.fn> } }
const start = vi.fn<(path: string, init: RequestInit) => Promise<Response>>()

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    popup = { closed: false, close: vi.fn(), focus: () => {}, location: { replace: vi.fn() } }
    vi.spyOn(window, 'open').mockImplementation(() => popup as unknown as Window)
    start.mockImplementation(async () => Response.json({ authorizationUrl: AUTHORIZATION_URL }))
    vi.stubGlobal('fetch', start)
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

const render = (element: ReactElement) => act(async () => root.render(element))
const click = (label: string) => act(async () => [...container.querySelectorAll('button')].find(b => b.textContent === label)!.click())
const answer = (data: Record<string, unknown>) => act(async () => void window.dispatchEvent(new MessageEvent('message', { data, origin: window.location.origin })))
const sent = () => start.mock.calls.map(([path, init]) => ({ path, body: JSON.parse(String(init.body)) }))

describe.each(FLOWS)('$name on the web', ({ element, path, body, channel, accountField, startError, secureNotice }) => {
    it('starts in the window of the click, and names the account that came back', async () => {
        await render(element(COWORKER))
        expect(container.querySelector('[role="alert"]') !== null).toBe(secureNotice)
        await click('Connect')
        expect(sent()).toEqual([{ path, body }])
        expect(popup.location.replace).toHaveBeenLastCalledWith(AUTHORIZATION_URL)

        await answer({ type: `${channel}-success`, key: 'gmail@other', [accountField]: 'other@acme.test' })
        expect(onAuthorized).not.toHaveBeenCalled()

        await answer({ type: `${channel}-success`, key: 'gmail@2', [accountField]: 'me@acme.test' })
        expect(onAuthorized).toHaveBeenCalledExactlyOnceWith('me@acme.test')
        expect(container.textContent).toContain('me@acme.test')
    })

    it('starts at mount for a Vault entry, in the window its caller opened', async () => {
        await render(element({ ...VAULT, autoStart: true, pendingPopup: popup as unknown as Window }))
        expect(sent()).toEqual([{ path, body: { vaultItemId: 'item-1' } }])
        expect(window.open).not.toHaveBeenCalled()
        expect(popup.location.replace).toHaveBeenLastCalledWith(AUTHORIZATION_URL)
    })

    it('says why the provider refused, and hears the retry', async () => {
        await render(element(COWORKER))
        await click('Connect')
        await answer({ type: `${channel}-error`, key: 'gmail@2', error: 'Access denied' })
        expect(container.textContent).toContain('Access denied')

        await click('Retry')
        await answer({ type: `${channel}-success`, key: 'gmail@2' })
        expect(onAuthorized).toHaveBeenCalledExactlyOnceWith(undefined)
        expect(container.textContent).toBe('Connected')
    })

    it('closes the window when the sign-in cannot start', async () => {
        start.mockRejectedValueOnce(null)
        await render(element(COWORKER))
        await click('Connect')
        expect(popup.close).toHaveBeenCalled()
        expect(container.textContent).toContain(startError)
    })
})
