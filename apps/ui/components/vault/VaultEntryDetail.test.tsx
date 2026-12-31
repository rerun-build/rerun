import type { VaultEntryView, VaultListing } from '@rerun/contracts'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { PendingLink } from '@/components/services/connect-link/connect-link'
import type { AuthMethodSummary } from '@/lib/services/types'
import type { SignInAttempt } from './VaultEntryDetail'

const shell = vi.hoisted(() => ({ desktop: false }))
// Server-rendered here: the hook reads the store's server snapshot, always off.
vi.mock('@/components/services/connect-link/connect-link', async original => ({ ...(await original<object>()), useSignInLinkOffered: () => shell.desktop }))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/app/api/_actions/chat.actions', () => ({}))
vi.mock('@/components/services/service-setup-driver', () => ({ useServiceSetupDriver: () => ({}), ServiceSetupDriverProvider: ({ children }: { children: unknown }) => children }))
vi.mock('@/components/brand/BrandProvider', () => ({ useBrand: () => ({}) }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))

const { VaultEntryDetail } = await import('./VaultEntryDetail')
const { ServiceConfigForm } = await import('@/components/services/ServiceConfigForm')

const LISTING: VaultListing = { entries: [], coworkers: [], canAdd: true, isAdmin: true, canRename: true }

function emailEntry(over: Partial<VaultEntryView> = {}): VaultEntryView {
    return {
        id: 'item-via',
        kind: 'service',
        slug: 'email-imap-smtp',
        name: 'Email (IMAP/SMTP)',
        customLabel: 'Email Via',
        status: 'active',
        authMethodId: 'default',
        config: { EMAIL_USER: 'via@agency.test', IMAP_HOST: 'mail.agency.test', SMTP_HOST: 'mail.agency.test' },
        mcpServers: [{ name: 'email', transport: 'stdio', command: 'npx', args: ['-y', 'mcp-mail-server'], headers: {} }],
        skills: [],
        agentIds: ['triage'],
        sharedWithAll: false,
        envKeys: ['RERUN_SVC_EMAIL_IMAP_SMTP_EMAIL_PASS'],
        coworkers: [{ id: 'c-triage', name: 'Triage' }],
        hiddenCoworkers: 0,
        canChange: true,
        ...over,
    } as unknown as VaultEntryView
}

function detailMarkup(entry: VaultEntryView, accounts: VaultEntryView[] = [entry], signIn: SignInAttempt | null = null): string {
    return renderToStaticMarkup(createElement(VaultEntryDetail, { entry, listing: LISTING, app: null, iconOf: () => null, accounts, onOpen: () => {}, onCoworkers: () => {}, signIn, onSignIn: () => {}, onTestChange: () => {}, onBack: () => {}, onChanged: async () => {} }))
}

const linear = (over: Partial<VaultEntryView> = {}) =>
    emailEntry({ id: 'item-linear', slug: 'linear', name: 'Linear', customLabel: 'Rerun', envKeys: [], mcpServers: [{ name: 'linear', transport: 'http', url: 'https://mcp.linear.test/mcp', headers: {} }], ...over } as Partial<VaultEntryView>)

const DISABLED = /\sdisabled=""/
const changeButton = (markup: string) => /<button[^>]*>Change credentials<\/button>/.exec(markup)?.[0] ?? null

describe('VaultEntryDetail', () => {
    it('lets an app connected with a key change its credentials once active (RER-989)', () => {
        const button = changeButton(detailMarkup(emailEntry()))
        expect(button).not.toBeNull()
        expect(button).not.toMatch(DISABLED)
    })

    it('keeps the button off for a member who may not change the entry', () => {
        expect(changeButton(detailMarkup(emailEntry({ canChange: false })))).toMatch(DISABLED)
    })

    it('offers no key to change on an app that signs in, nor on a secret', () => {
        const oauth = emailEntry({ slug: 'notion', name: 'Notion', oauth: { serverName: 'notion', url: 'https://mcp.notion.test/mcp' } } as Partial<VaultEntryView>)
        expect(changeButton(detailMarkup(oauth))).toBeNull()
        expect(changeButton(detailMarkup(emailEntry({ kind: 'secret', slug: null } as Partial<VaultEntryView>)))).toBeNull()
    })

    it('opens on what the connection lets a coworker do, each tool read the way a person says it', () => {
        const health = { toolCount: 3, tools: [{ name: 'linear_search_issues', reads: true }, { name: 'create_issue', reads: false }, { name: 'x', title: 'Add comment', reads: false }] }
        const markup = detailMarkup(linear({ health } as Partial<VaultEntryView>))
        expect(markup).toContain('3 tools')
        expect(markup).toContain('2 of them change things')
        expect(markup).toContain('Search issues')
        expect(markup).toContain('Add comment')
    })

    it('says how many tools there are when no test listed them yet, and nothing before any test', () => {
        expect(detailMarkup(linear({ health: { toolCount: 8 } } as Partial<VaultEntryView>))).toContain('8 tools')
        expect(detailMarkup(linear())).not.toMatch(/\d+ tools?</)
    })

    it('carries the way back in on the tile of a signed-out account, not in a banner', () => {
        const signedOut = linear({ id: 'item-linear-2', customLabel: 'Acme', status: 'needs_auth', oauth: { serverName: 'linear', url: 'https://mcp.linear.test/mcp' }, tokens: ['linear'] } as Partial<VaultEntryView>)
        const markup = detailMarkup(linear(), [linear(), signedOut])
        expect(markup.match(/Sign in again/g)).toHaveLength(1)
        expect(markup).not.toContain('Signed out: its coworkers')
    })

    it('asks an account that was never signed in to sign in, not to sign in again', () => {
        const waiting = linear({ id: 'item-linear-2', customLabel: 'Acme', status: 'needs_auth', oauth: { serverName: 'linear', url: 'https://mcp.linear.test/mcp' }, tokens: [] } as Partial<VaultEntryView>)
        const markup = detailMarkup(linear(), [linear(), waiting])
        expect(markup).not.toContain('Sign in again')
        expect(markup).toMatch(/>Sign in<\/button>/)
    })
})

describe('VaultEntryDetail in the desktop app', () => {
    const LINK_MENU = 'aria-label="More ways to connect"'
    const signedOut = () => linear({ status: 'needs_auth', oauth: { serverName: 'linear', url: 'https://mcp.linear.test/mcp' }, tokens: ['linear'] } as Partial<VaultEntryView>)

    it('offers the sign-in link next to Sign in again and Reconnect, and nothing more on the web', () => {
        const active = linear({ oauth: { serverName: 'linear', url: 'https://mcp.linear.test/mcp' }, tokens: ['linear'] } as Partial<VaultEntryView>)
        const other = { ...signedOut(), id: 'item-linear-2', customLabel: 'Acme' } as VaultEntryView
        expect(detailMarkup(active, [active, other])).not.toContain(LINK_MENU)

        shell.desktop = true
        expect(detailMarkup(active, [active, other])).toContain(LINK_MENU)
        shell.desktop = false
    })

    it('leaves no second Sign in again on the tile while a copied link waits, and keeps it to start a refused sign-in again', () => {
        const link: PendingLink = { url: Promise.resolve(''), fill: () => {}, drop: () => {}, dropped: new AbortController().signal }
        expect(detailMarkup(signedOut(), undefined, { popup: null, startedAt: 1 })).toContain('Sign in again')
        expect(detailMarkup(signedOut(), undefined, { popup: null, link, startedAt: 1 })).not.toContain('Sign in again')
    })
})

describe('ServiceConfigForm initialValues', () => {
    const key: AuthMethodSummary = {
        id: 'default',
        label: '',
        kind: 'key',
        recommended: true,
        requiresSecrets: true,
        inputs: [
            { key: 'EMAIL_USER', label: 'Email address', type: 'text', secret: false, required: true },
            { key: 'EMAIL_PASS', label: 'App password', type: 'password', secret: true, required: true },
        ],
    } as AuthMethodSummary

    it('fills the form back in with what the account kept, never its secret', () => {
        const markup = renderToStaticMarkup(createElement(ServiceConfigForm, { agentId: '', slug: 'email-imap-smtp', instanceKey: 'item-via', name: 'Email (IMAP/SMTP)', authMethods: [key], initialMethodId: 'default', initialValues: { EMAIL_USER: 'via@agency.test', EMAIL_PASS: 'leaked' }, vault: true }))
        expect(markup).toContain('value="via@agency.test"')
        expect(markup).not.toContain('leaked')
    })
})
