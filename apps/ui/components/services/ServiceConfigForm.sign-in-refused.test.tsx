// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AuthMethodSummary } from '@/lib/services/types'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    // One translator per namespace, as next-intl keeps it: a new one each render would re-run the discovery effect forever.
    const translators = new Map<string, ReturnType<typeof createTranslator>>()
    const translator = (namespace: string) => translators.get(namespace) ?? translators.set(namespace, createTranslator({ locale: 'en', messages, namespace: namespace as never })).get(namespace)!
    return { useLocale: () => 'en', useTranslations: translator }
})
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/components/services/service-setup-driver', () => ({ useServiceSetupDriver: () => ({}) }))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({ name: 'Rerun' }) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/components/services/sign-in-popup', () => ({ openPendingSignInPopup: () => null }))

const { ServiceConfigForm } = await import('./ServiceConfigForm')

const ADOBE_MCP = 'https://adobe-creativity.adobe.io/mcp'
const OAUTH_METHOD = { id: 'oauth', kind: 'oauth', label: 'Sign in', inputs: [] } as unknown as AuthMethodSummary

const REFUSAL = {
    code: 'signInRedirectNotAllowed',
    params: { server: 'ims-na1.adobelogin.com', brand: 'Rerun', reason: 'Invalid redirect URI' },
    error: "ims-na1.adobelogin.com doesn't let Rerun sign in. A coworker can still use it in its browser.",
}

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input)
            if (url.endsWith('/api/mcp/oauth/discover')) return Response.json({ metadata: {} })
            if (url.endsWith('/api/mcp/oauth/start')) return Response.json(REFUSAL, { status: 400 })
            throw new Error(`unexpected fetch ${url}`)
        }),
    )
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.unstubAllGlobals()
})

const buttons = () => [...container.querySelectorAll('button')].map(b => b.textContent)
const button = (label: string) => [...container.querySelectorAll('button')].find(b => b.textContent === label) ?? null

async function connectAndGetRefused(askCoworker?: { app: string; name?: string; send: (prompt: string) => void }) {
    await act(async () =>
        root.render(createElement(ServiceConfigForm, { agentId: '', slug: 'adobe', name: 'Adobe', authMethods: [OAUTH_METHOD], vault: true, initialAuthTarget: { oauth: { serverName: 'adobe', url: ADOBE_MCP } }, askCoworker })),
    )
    await act(async () => button('Connect')!.click())
    expect(container.textContent).toContain(REFUSAL.error)
}

describe('ServiceConfigForm when the server refuses Rerun’s sign-in (RER-1760)', () => {
    it('offers to ask a coworker, who gets the prompt to use the app in its browser', async () => {
        const send = vi.fn()
        await connectAndGetRefused({ app: 'Adobe', name: 'Chief of Staff', send })

        await act(async () => button('Ask Chief of Staff')!.click())

        expect(send).toHaveBeenCalledWith("Adobe doesn't let Rerun connect to its MCP server. Open Adobe in your browser instead, and ask me when you need me to sign in.")
    })

    it('keeps Retry alone when nobody can be asked', async () => {
        await connectAndGetRefused()

        expect(buttons()).toEqual(['Retry'])
    })
})
