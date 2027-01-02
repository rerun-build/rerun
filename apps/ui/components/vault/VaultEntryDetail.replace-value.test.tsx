// @vitest-environment happy-dom
import type { VaultEntryView, VaultListing } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

vi.mock('next-intl', async () => {
    const { createTranslator } = await import('use-intl')
    const { loadMessages } = await import('@rerun/i18n/messages')
    const messages = await loadMessages('en')
    return { useLocale: () => 'en', useTranslations: (namespace: string) => createTranslator({ locale: 'en', messages, namespace: namespace as never }) }
})
const actions = vi.hoisted(() => ({ attachVaultEntryAction: vi.fn(), replaceVaultSecretAction: vi.fn() }))
vi.mock('@/app/api/_actions/vault.actions', () => actions)
vi.mock('@/app/api/_actions/chat.actions', () => ({}))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('sonner', () => ({ toast }))

const { VaultEntryDetail } = await import('./VaultEntryDetail')

const LISTING: VaultListing = { entries: [], coworkers: [], canAdd: true, isAdmin: true, canRename: true } as unknown as VaultListing

const SECRET = {
    id: 'item-wp',
    kind: 'secret',
    slug: null,
    name: 'Website Manager WordPress login',
    status: 'active',
    mcpServers: [],
    skills: [],
    agentIds: ['e-web'],
    sharedWithAll: false,
    envKeys: ['WP_USER', 'WP_APP_PASSWORD'],
    coworkers: [],
    hiddenCoworkers: 0,
    canChange: true,
} as unknown as VaultEntryView

MotionGlobalConfig.skipAnimations = true

let container: HTMLDivElement
let root: Root
let onChanged: Mock<() => Promise<void>>

async function render(entry: VaultEntryView) {
    await act(async () => root.render(createElement(VaultEntryDetail, { entry, listing: LISTING, app: null, iconOf: () => null, accounts: [entry], onOpen: () => {}, onCoworkers: () => {}, signIn: null, onSignIn: () => {}, onTestChange: () => {}, onBack: () => {}, onChanged })))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
    onChanged = vi.fn(async () => {})
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

const button = (label: string) => [...container.querySelectorAll('button')].find(b => b.textContent === label) ?? null
const field = (key: string) => container.querySelector<HTMLInputElement>(`input[aria-label="${key}"]`)

async function type(input: HTMLInputElement, value: string) {
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

describe('Replace value of a secret (RER-1640)', () => {
    it('is offered on a secret only, and greyed out for a member who may not change it', async () => {
        await render({ ...SECRET, kind: 'mcp' } as VaultEntryView)
        expect(button('Replace value')).toBeNull()
        await render({ ...SECRET, canChange: false })
        expect(button('Replace value')!.disabled).toBe(true)
    })

    it('sends only the variables typed, then closes and reads the entry again', async () => {
        actions.replaceVaultSecretAction.mockResolvedValue({ ok: true, result: {} })
        await render(SECRET)
        await act(async () => button('Replace value')!.click())
        expect(button('Replace')!.disabled).toBe(true)

        await type(field('WP_APP_PASSWORD')!, 'abcd efgh')
        await act(async () => button('Replace')!.click())

        expect(actions.replaceVaultSecretAction).toHaveBeenCalledWith('item-wp', { WP_APP_PASSWORD: 'abcd efgh' })
        expect(toast.success).toHaveBeenCalledWith('Value replaced')
        expect(onChanged).toHaveBeenCalledOnce()
        expect(field('WP_APP_PASSWORD')).toBeNull()
        expect(button('Replace value')).not.toBeNull()
    })

    it('keeps the form open with the reason when the Vault refuses', async () => {
        actions.replaceVaultSecretAction.mockResolvedValue({ ok: false, error: 'Lea already gets WP_USER from another Vault entry' })
        await render(SECRET)
        await act(async () => button('Replace value')!.click())
        await type(field('WP_USER')!, 'admin2')
        await act(async () => button('Replace')!.click())

        expect(container.textContent).toContain('Lea already gets WP_USER from another Vault entry')
        expect(field('WP_USER')).not.toBeNull()
        expect(onChanged).not.toHaveBeenCalled()
    })

    it('shows where a login made by a coworker works and its email, and takes a new password', async () => {
        await render({ ...SECRET, name: 'Portal', label: 'ops@acme.test', login: { site: 'portal.test', passwordVar: 'LOGIN_PORTAL_TEST_PASSWORD' }, envKeys: ['LOGIN_PORTAL_TEST_PASSWORD'] } as VaultEntryView)
        expect(container.textContent).toContain('portal.test')
        expect(container.textContent).toContain('ops@acme.test')
        await act(async () => button('Replace value')!.click())
        expect(field('LOGIN_PORTAL_TEST_PASSWORD')!.type).toBe('password')
    })

    it('names no field of a secret that holds a single variable: its chip already does', async () => {
        await render({ ...SECRET, envKeys: ['WP_PASSWORD'] })
        await act(async () => button('Replace value')!.click())
        expect(field('WP_PASSWORD')).not.toBeNull()
        expect(container.querySelector('label[for="vault-secret-value-WP_PASSWORD"]')).toBeNull()
    })
})
