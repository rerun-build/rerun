// @vitest-environment happy-dom
import type { VaultEntryView, VaultListing } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SignInAttempt } from './VaultEntryDetail'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    // The same function at every render, as next-intl gives it: the MCP sign-in reads its server again when it changes.
    const translators = new Map<string, unknown>()
    const translatorOf = (namespace: string) => {
        if (!translators.has(namespace)) translators.set(namespace, createTranslator({ locale: 'en', messages, namespace: namespace as never }))
        return translators.get(namespace)
    }
    return { useLocale: () => 'en', useTranslations: translatorOf }
})
vi.mock('@/app/api/_actions/vault.actions', () => ({ attachVaultEntryAction: vi.fn(), markVaultEntryAuthorizedAction: (id: string) => markAuthorized(id), vaultCatalogAction: async () => ({ ok: true, result: [] }) }))
vi.mock('@/app/api/_actions/chat.actions', () => ({}))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/components/services/sign-in-popup', () => ({ openPendingSignInPopup: () => popup, redirectPendingSignInPopup: () => popup }))

vi.mock('sonner', () => ({ toast: { error: (message: string) => toasts.push(message), success: () => {} } }))

const { VaultEntryDetail } = await import('./VaultEntryDetail')

const markAuthorized = vi.fn<(id: string) => Promise<{ ok: boolean; code?: string }>>()
const toasts: string[] = []

// A browser hands back the same window while the one of the refused sign-in is still open.
const popup = { closed: false, close: () => {} } as Window

const LISTING = { entries: [], coworkers: [], canAdd: true, isAdmin: true, canRename: true } as unknown as VaultListing

const signedOut = (over: Partial<VaultEntryView>) =>
    ({
        id: 'item-1',
        kind: 'service',
        slug: 'acme',
        name: 'Acme',
        status: 'needs_auth',
        config: {},
        mcpServers: [],
        skills: [],
        agentIds: [],
        sharedWithAll: false,
        envKeys: [],
        tokens: [],
        coworkers: [],
        hiddenCoworkers: 0,
        canChange: true,
        ...over,
    }) as unknown as VaultEntryView

const MCP_URL = 'https://mcp.acme.test/mcp'

// The page animates; happy-dom cancels each animation with an AbortError.
MotionGlobalConfig.skipAnimations = true

function Page({ entry }: { entry: VaultEntryView }) {
    const [signIn, setSignIn] = useState<SignInAttempt | null>(null)
    return createElement(VaultEntryDetail, { entry, listing: LISTING, app: null, iconOf: () => null, accounts: [entry], onOpen: () => {}, onCoworkers: () => {}, signIn, onSignIn: setSignIn, onTestChange: () => {}, onBack: () => {}, onChanged: async () => {} })
}

let container: HTMLDivElement
let root: Root
let requests: string[]

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 20))))

async function clickSignIn() {
    const button = [...container.querySelectorAll('button')].find(b => /^Sign in/.test(b.textContent ?? ''))
    if (!button) throw new Error(`no sign-in button in: ${container.textContent}`)
    await act(async () => button.click())
    await settle()
}

async function report(data: object) {
    await act(async () => void window.dispatchEvent(new MessageEvent('message', { origin: window.location.origin, data })))
    await settle()
}

const refuse = (type: string) => report({ type, code: 'authorizationFailed' })

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    requests = []
    toasts.length = 0
    markAuthorized.mockReset().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', async (input: string) => {
        requests.push(String(input))
        return Response.json({ authorizationUrl: 'https://auth.acme.test/authorize', metadata: {}, clientInfo: null })
    })
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
})

describe('signing in again after a refused sign-in', () => {
    it.each([
        ['an MCP server', { oauth: { serverName: 'acme', url: MCP_URL } }, 'mcp-oauth-error', '/api/mcp/oauth/start'],
        ['an app Rerun signs in to', { managed: { provider: 'typeform', serverName: 'acme' } }, 'managed-oauth-error', '/api/oauth/managed/typeform/start'],
        ['an app connected through Composio', { composio: { toolkit: 'acme', serverName: 'acme' } }, 'composio-oauth-error', '/api/oauth/composio/start'],
    ])('starts a new sign-in of %s', async (_name, over, refusal, start) => {
        await act(async () => root.render(createElement(Page, { entry: signedOut(over as Partial<VaultEntryView>) })))
        const started = () => requests.filter(url => url === start).length

        await clickSignIn()
        expect(started()).toBe(1)
        await refuse(refusal)

        await clickSignIn()
        expect(started()).toBe(2)
    })
})

describe('the end of an MCP sign-in', () => {
    const entry = signedOut({ oauth: { serverName: 'acme', url: MCP_URL } } as Partial<VaultEntryView>)

    it('says nothing once the entry is signed in', async () => {
        await act(async () => root.render(createElement(Page, { entry })))
        await clickSignIn()
        await report({ type: 'mcp-oauth-success', serverName: 'acme' })
        expect(markAuthorized).toHaveBeenCalledWith('item-1')
        expect(toasts).toEqual([])
    })

    it('says why the entry was not signed in, and offers the sign-in again', async () => {
        markAuthorized.mockResolvedValue({ ok: false, code: 'engineUnreachable' })
        await act(async () => root.render(createElement(Page, { entry })))
        await clickSignIn()
        await report({ type: 'mcp-oauth-success', serverName: 'acme' })
        expect(toasts).toHaveLength(1)
        await clickSignIn()
        expect(requests.filter(url => url === '/api/mcp/oauth/start')).toHaveLength(2)
    })
})
