// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { BRAND, button, buttons, click, container, item, lastButton, menu, noop, ok, render, submit, type } from '@/ee/test/console-dom'
import { inConsole } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import type { ConsoleDomain, ConsoleEmailDomain } from '../types'
import { DomainsView, type DomainsViewProps } from './DomainsView'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const domain = (hostname: string, overrides: Partial<ConsoleDomain> = {}): ConsoleDomain => ({ id: hostname, hostname, status: 'pending', problem: null, failing: false, error: null, records: [{ type: 'CNAME', name: hostname.split('.')[0]!, value: 'edge.nordlys.test' }], lastCheckedAt: null, ...overrides })
const LIVE = domain('live.nordlys.agency', { status: 'active', records: [] })
const WRONG = domain('app.nordlys.agency', { status: 'error', problem: 'elsewhere', error: 'It points elsewhere.' })
const LOST = domain('gone.nordlys.agency', { status: 'active', problem: 'elsewhere', failing: true, error: 'This domain points somewhere else.' })

const view = (props: Partial<DomainsViewProps> = {}) => (
    <DomainsView
        brand={BRAND}
        defaultHostname="nordlys.shared.test"
        domains={[]}
        pages={null}
        pagesDefaultHostname={null}
        email={{ domain: null, address: 'hey@shared.test', available: true }}
        coworkerEmail={null}
        checkingId={null}
        block={null}
        onAdd={vi.fn(ok)}
        onCheck={noop}
        onRemove={noop}
        onAddPages={vi.fn(ok)}
        onSetEmail={vi.fn(ok)}
        onCheckEmail={noop}
        onRemoveEmail={noop}
        onSetCoworkerEmail={vi.fn(ok)}
        onCheckCoworkerEmail={noop}
        onRemoveCoworkerEmail={noop}
        {...props}
    />
)

const has = (name: string) => buttons().some(candidate => candidate.textContent?.trim() === name)
const page = () => document.body.textContent

describe('the app domain', () => {
    it('adds the domain of a pasted address, and refuses a bare one', async () => {
        const onAdd = vi.fn(ok)
        await render(view({ onAdd }))
        await type('#domain-app', 'acme.com')
        await submit()
        expect(onAdd).not.toHaveBeenCalled()
        expect(page()).toContain('Use a subdomain, like app.acme.com')

        await type('#domain-app', 'https://App.acme.com/')
        await submit()
        expect(onAdd).toHaveBeenCalledExactlyOnceWith('app.acme.com')
    })

    it('says what is missing when nothing was typed', async () => {
        const onAdd = vi.fn(ok)
        await render(view({ onAdd }))
        await submit()
        expect(onAdd).not.toHaveBeenCalled()
        expect(page()).toContain('Enter your domain to continue.')
    })

    it('keeps what was typed when the server refuses it, with the reason', async () => {
        await render(view({ onAdd: vi.fn(async () => ({ ok: false as const, error: 'This domain is used elsewhere.' })) }))
        await type('#domain-app', 'app.acme.com')
        await submit()
        expect(page()).toContain('This domain is used elsewhere.')
        expect(document.querySelector<HTMLInputElement>('#domain-app')!.value).toBe('app.acme.com')
    })

    it('shows the record and the reason until it is live', async () => {
        const onCheck = vi.fn()
        await render(view({ domains: [WRONG], onCheck }))
        for (const text of ['app.nordlys.agency', 'edge.nordlys.test', 'It points elsewhere.', 'Needs a fix']) expect(container.textContent).toContain(text)
        await click(button('Check now'))
        expect(onCheck).toHaveBeenCalledExactlyOnceWith(WRONG)
    })

    it('gives a domain up before another one is typed', async () => {
        const onRemove = vi.fn()
        await render(view({ domains: [WRONG], onRemove }))
        await click(button('Change'))
        expect(onRemove).not.toHaveBeenCalled()
        await click(lastButton('Change'))
        expect(onRemove).toHaveBeenCalledExactlyOnceWith(WRONG)
    })

    it('writes the records in a mail to whoever manages the DNS', async () => {
        await render(view({ domains: [WRONG] }))
        await click(button('Someone else manages your DNS?'))
        await type('#handoff-app-email', 'it@acme.test')
        const mail = decodeURIComponent(document.querySelector<HTMLAnchorElement>('a[href^="mailto:"]')!.getAttribute('href')!)
        expect(mail).toContain('mailto:it@acme.test')
        expect(mail).toContain('edge.nordlys.test')
    })

    it('shows what to publish again, and a check, for a domain still served whose DNS left', async () => {
        const onCheck = vi.fn()
        await render(view({ domains: [LOST], onCheck }))
        for (const text of ['gone.nordlys.agency stopped pointing here', 'This domain points somewhere else.', 'edge.nordlys.test']) expect(container.textContent).toContain(text)
        await click(button('Check now'))
        expect(onCheck).toHaveBeenCalledExactlyOnceWith(LOST)
    })

    it('leads with the domain being served, and removes it after a confirmation', async () => {
        const onRemove = vi.fn()
        await render(view({ domains: [LIVE], onRemove }))
        expect(container.textContent).toContain('live.nordlys.agency is live')
        expect(container.textContent).toContain('nordlys.shared.test still works too.')
        await menu('More about live.nordlys.agency')
        await click(item('Remove'))
        expect(onRemove).not.toHaveBeenCalled()
        await click(lastButton('Remove'))
        expect(onRemove).toHaveBeenCalledExactlyOnceWith(LIVE)
    })
})

describe('the other app domains', () => {
    it('opens on the one that waits for its records', async () => {
        const onCheck = vi.fn()
        await render(view({ domains: [WRONG, LIVE], onCheck }))
        expect(container.textContent).toContain('live.nordlys.agency is live')
        expect(container.textContent).toContain('It points elsewhere.')
        await click(button('Check now'))
        expect(onCheck).toHaveBeenCalledExactlyOnceWith(WRONG)
    })

    it('adds one more, its field open until the server answered', async () => {
        let answer: (result: { ok: true }) => void = noop
        const onAdd = vi.fn(() => new Promise<{ ok: true }>(resolve => (answer = resolve)))
        await render(view({ domains: [LIVE], onAdd }))
        await click(button('Show'))
        await click(button('Add another domain'))
        await type('#domain-app', 'app.acme.com')
        await submit()
        await submit()
        expect(onAdd).toHaveBeenCalledExactlyOnceWith('app.acme.com')
        expect(document.querySelector('#domain-app')).not.toBeNull()

        await act(async () => answer({ ok: true }))
        expect(document.querySelector('#domain-app')).toBeNull()
    })
})

describe('the published pages', () => {
    it('says where they open, and takes a domain of its own, bare or not', async () => {
        const onAddPages = vi.fn(ok)
        await render(view({ pagesDefaultHostname: 'pages.shared.test', onAddPages }))
        await click(button('Show'))
        expect(container.textContent).toContain('your-page.pages.shared.test')
        await click(button('Use your domain'))
        await type('#domain-pages', 'nordlys-sites.com')
        await submit()
        expect(onAddPages).toHaveBeenCalledExactlyOnceWith('nordlys-sites.com')
    })

    it('says what to publish until its domain is live', async () => {
        const pages = domain('pages.nordlys.agency', { records: [{ type: 'CNAME', name: '*.pages.nordlys.agency', value: 'edge.nordlys.test' }] })
        await render(view({ pagesDefaultHostname: 'pages.shared.test', pages }))
        expect(container.textContent).toContain('*.pages.nordlys.agency')
        expect(container.textContent).toContain('your-page.pages.shared.test')
    })

    it('has no section where pages have no host', async () => {
        await render(view())
        await click(button('Show'))
        expect(container.textContent).not.toContain('Published pages')
    })
})

describe('the emails', () => {
    const pending: ConsoleEmailDomain = {
        domain: 'mail.nordlys.agency',
        address: 'hey@mail.nordlys.agency',
        status: 'pending',
        problem: null,
        error: null,
        records: [
            { type: 'TXT', name: 'sender._domainkey.mail', value: 'p=MIGf', priority: null },
            { type: 'MX', name: 'send.mail', value: 'feedback.mail.test', priority: 10 },
        ],
        lastCheckedAt: null,
    }
    const shared = { domain: null, address: 'hey@shared.test', available: true }

    it('shows the shared address they leave from, and adds a domain of their own', async () => {
        const onSetEmail = vi.fn(ok)
        await render(view({ onSetEmail }))
        await click(button('Show'))
        expect(container.textContent).toContain('hey@shared.test')
        expect(container.textContent).toContain('Shared address')
        await click(button('Use your domain'))
        await type('#domain-email', 'nordlys.agency')
        await submit()
        expect(onSetEmail).not.toHaveBeenCalled()
        expect(page()).toContain('Use a subdomain, like mail.nordlys.agency')
        await type('#domain-email', 'Mail.Nordlys.agency')
        await submit()
        expect(onSetEmail).toHaveBeenCalledExactlyOnceWith('mail.nordlys.agency')
    })

    it('shows the records to publish, the priority of the MX, and a check, until the domain is verified', async () => {
        const onCheckEmail = vi.fn()
        await render(view({ email: { ...shared, domain: { ...pending, problem: 'records', error: 'The records are not there yet.' } }, onCheckEmail }))
        for (const text of ['mail.nordlys.agency', 'The records are not there yet.', 'Priority 10', 'Your emails leave from hey@mail.nordlys.agency']) expect(container.textContent).toContain(text)
        expect(has('Use your domain')).toBe(false)
        await click(button('Check now'))
        expect(onCheckEmail).toHaveBeenCalledOnce()
    })

    it('sends from the verified domain, and gives it up after a confirmation', async () => {
        const onRemoveEmail = vi.fn()
        await render(view({ email: { domain: { ...pending, status: 'verified', records: [] }, address: 'hey@mail.nordlys.agency', available: true }, onRemoveEmail }))
        await click(button('Show'))
        expect(container.textContent).toContain('hey@mail.nordlys.agency')
        expect(has('Check now')).toBe(false)
        await menu('More about mail.nordlys.agency')
        await click(item('Remove'))
        expect(page()).toContain('Your emails go back to the shared address.')
        await click(lastButton('Remove'))
        expect(onRemoveEmail).toHaveBeenCalledOnce()
    })

    it('says why where no domain can be added', async () => {
        await render(view({ email: { ...shared, available: false } }))
        await click(button('Show'))
        expect(container.textContent).toContain('Sending domains are not available here.')
        expect(has('Use your domain')).toBe(false)
    })
})

describe('the coworkers’ addresses', () => {
    const shared = { domain: null, current: 'team.shared.test', available: true }
    const waiting: ConsoleEmailDomain = { domain: 'agents.nordlys.agency', address: 'hey@agents.nordlys.agency', status: 'pending', problem: null, error: null, records: [{ type: 'MX', name: 'agents', value: 'receive.mail.test', priority: 10 }], lastCheckedAt: null }

    it('shows the shared domain they are on, and adds a subdomain of their own', async () => {
        const onSetCoworkerEmail = vi.fn(ok)
        await render(view({ coworkerEmail: shared, onSetCoworkerEmail }))
        await click(button('Show'))
        expect(container.textContent).toContain('@team.shared.test')
        await click(lastButton('Use your domain'))
        await type('#domain-coworker', 'nordlys.agency')
        await submit()
        expect(page()).toContain('Use a subdomain, like agents.nordlys.agency')
        await type('#domain-coworker', 'agents.nordlys.agency')
        await submit()
        expect(onSetCoworkerEmail).toHaveBeenCalledExactlyOnceWith('agents.nordlys.agency')
    })

    it('shows the MX to publish until it is verified, then the domain as theirs', async () => {
        const onCheckCoworkerEmail = vi.fn()
        await render(view({ coworkerEmail: { ...shared, domain: waiting }, onCheckCoworkerEmail }))
        expect(container.textContent).toContain('receive.mail.test')
        expect(container.textContent).toContain("Your coworkers' addresses end with @agents.nordlys.agency")
        await click(button('Check now'))
        expect(onCheckCoworkerEmail).toHaveBeenCalledOnce()

        await render(view({ coworkerEmail: { domain: { ...waiting, status: 'verified', records: [] }, current: 'agents.nordlys.agency', available: true } }))
        expect(container.textContent).toContain('@agents.nordlys.agency')
        expect(has('Check now')).toBe(false)
    })

    it('is not there where coworkers have no address', async () => {
        await render(view())
        await click(button('Show'))
        expect(container.textContent).not.toContain('Coworker addresses')
    })
})

describe('a Member', () => {
    const shown = (props: Partial<DomainsViewProps>) => inConsole(<WriteGuardProvider>{view({ block: 'ownerOnly', ...props })}</WriteGuardProvider>, { role: 'admin' })

    it('reads the domains, and is told who can check one', async () => {
        const onCheck = vi.fn()
        await shown({ domains: [WRONG], onCheck })
        expect(container.textContent).toContain('edge.nordlys.test')
        expect(button('Check now').disabled).toBe(false)
        await click(button('Check now'))
        expect(onCheck).not.toHaveBeenCalled()
        expect(page()).toContain('Only an admin can do this')
    })

    it('is asked to confirm nothing it may not do', async () => {
        const onRemove = vi.fn()
        await shown({ domains: [LIVE], onRemove })
        await menu('More about live.nordlys.agency')
        await click(item('Remove'))
        expect(page()).not.toContain('Remove live.nordlys.agency?')
        expect(onRemove).not.toHaveBeenCalled()
    })

    it('adds none', async () => {
        const onAdd = vi.fn(ok)
        await shown({ onAdd })
        expect(document.querySelector<HTMLInputElement>('#domain-app')!.readOnly).toBe(true)
        await submit()
        expect(onAdd).not.toHaveBeenCalled()
        expect(page()).toContain('Only an admin can do this')
    })
})
