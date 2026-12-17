// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { BRAND, button, buttons, click, container, isOff, item, lastButton, menu, noop, ok, reasonOf, render, submit, type } from '@/ee/test/console-dom'

import { DomainsView } from './DomainsView'
import type { ConsoleCoworkerEmail, ConsoleEmailDomain, ConsoleEmailSending } from './types'

describe('DomainsView', () => {
    const SHARED: ConsoleEmailSending = { domain: null, address: 'hey@rerun.work', available: true }
    const sending = (email: ConsoleEmailSending = SHARED, handlers: { onSetEmail?: (domain: string) => Promise<{ ok: true }>; onCheckEmail?: () => void; onRemoveEmail?: () => void } = {}) => ({ email, onSetEmail: vi.fn(ok), onCheckEmail: noop, onRemoveEmail: noop, pages: null, pagesDefaultHostname: null, onAddPages: vi.fn(ok), coworkerEmail: null, onSetCoworkerEmail: vi.fn(ok), onCheckCoworkerEmail: noop, onRemoveCoworkerEmail: noop, ...handlers })
    const view = (onAdd = vi.fn(ok), block: 'ownerOnly' | null = null) => (
        <DomainsView
            {...sending()}
            brand={BRAND}
            defaultHostname="nordlys.rerun.work"
            domains={[
                { id: 'd1', hostname: 'app.nordlys.agency', status: 'error', error: 'It points elsewhere.', records: [{ type: 'CNAME', name: 'app', value: 'edge.rerun.work' }], lastCheckedAt: null },
                { id: 'd2', hostname: 'live.nordlys.agency', status: 'active', error: null, records: [{ type: 'CNAME', name: 'live', value: 'edge.rerun.work' }], lastCheckedAt: null },
            ]}
            checkingId={null}
            block={block}
            onAdd={onAdd}
            onCheck={noop}
            onRemove={noop}
        />
    )

    it('says where the published pages open, then what to publish for a pages domain of their own', async () => {
        const pending = { id: 'p1', hostname: 'pages.nordlys.agency', status: 'pending' as const, error: null, records: [{ type: 'CNAME' as const, name: '*.pages.nordlys.agency', value: 'edge.teamhq.cloud' }], lastCheckedAt: null }
        await render(<DomainsView {...sending()} pagesDefaultHostname="sharedpage.space" brand={BRAND} defaultHostname="nordlys.teamhq.cloud" domains={[]} checkingId={null} block={null} onAdd={vi.fn(ok)} onCheck={noop} onRemove={noop} />)
        expect(container.textContent).toContain('Published pages')
        expect(container.textContent).toContain('your-page.sharedpage.space')
        expect(buttons().filter(candidate => candidate.textContent === 'Use your domain')).toHaveLength(2)

        await render(<DomainsView {...sending()} pages={pending} pagesDefaultHostname="sharedpage.space" brand={BRAND} defaultHostname="nordlys.teamhq.cloud" domains={[]} checkingId={null} block={null} onAdd={vi.fn(ok)} onCheck={noop} onRemove={noop} />)
        expect(container.textContent).toContain('*.pages.nordlys.agency')
        expect(container.textContent).toContain('Moving to pages.nordlys.agency')
    })

    it('has no pages section where pages have no host', async () => {
        await render(view())
        expect(container.textContent).not.toContain('Published pages')
    })

    it('shows the record and the reason until the domain is live', async () => {
        await render(view())
        expect(container.textContent).toContain('It points elsewhere.')
        expect(container.textContent).toContain('edge.rerun.work')
        expect(buttons().filter(candidate => candidate.getAttribute('aria-label') === 'Check now')).toHaveLength(1)
    })

    it('shows what to publish again, and a check, for a domain still served whose DNS left', async () => {
        const failing = { id: 'd3', hostname: 'gone.nordlys.agency', status: 'active' as const, error: 'This domain points somewhere else.', records: [{ type: 'CNAME' as const, name: 'gone', value: 'edge.rerun.work' }], lastCheckedAt: null }
        const onCheck = vi.fn()
        await render(<DomainsView {...sending()} brand={BRAND} defaultHostname="nordlys.rerun.work" domains={[failing]} checkingId={null} block={null} onAdd={vi.fn(ok)} onCheck={onCheck} onRemove={noop} />)
        expect(container.textContent).toContain('gone.nordlys.agency stopped pointing here')
        expect(container.textContent).toContain('This domain points somewhere else.')
        expect(container.textContent).toContain('edge.rerun.work')
        await click(button('Check now'))
        expect(onCheck).toHaveBeenCalledWith(failing)
    })

    it('stays open, Cancel off, until the domain it sent is answered', async () => {
        let answer: (result: { ok: true }) => void = noop
        const onAdd = vi.fn(() => new Promise<{ ok: true }>(resolve => (answer = resolve)))
        await render(view(onAdd))
        await click(button('Add a domain'))
        await type('#organization-hostname', 'app.acme.com')
        await submit()
        expect(lastButton('Cancel').disabled).toBe(true)
        await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
        expect(document.querySelector('#organization-hostname')).not.toBeNull()

        await act(async () => answer({ ok: true }))
        expect(document.querySelector('#organization-hostname')).toBeNull()
    })

    it('adds the domain of a pasted address, and refuses a bare one', async () => {
        const onAdd = vi.fn(ok)
        await render(view(onAdd))
        await click(button('Add a domain'))
        await type('#organization-hostname', 'acme.com')
        await submit()
        expect(onAdd).not.toHaveBeenCalled()
        expect(document.body.textContent).toContain('Use a subdomain, like app.acme.com')

        await type('#organization-hostname', 'https://App.acme.com/')
        await submit()
        expect(onAdd).toHaveBeenCalledWith('app.acme.com')
    })

    it('is read only for an admin', async () => {
        await render(view(vi.fn(ok), 'ownerOnly'))
        for (const name of ['Add a domain', 'Check now']) expect(await reasonOf(button(name)), name).toBe('Only an owner can do this')
        await menu('More about app.nordlys.agency')
        expect(isOff(item('Remove'))).toBe(true)
    })

    it('leads with the domain being served, the included address under it', async () => {
        const onRemove = vi.fn()
        await render(<DomainsView {...sending()} brand={BRAND} defaultHostname="nordlys.rerun.work" domains={[{ id: 'd2', hostname: 'live.nordlys.agency', status: 'active', error: null, records: [], lastCheckedAt: null }]} checkingId={null} block={null} onAdd={vi.fn(ok)} onCheck={noop} onRemove={onRemove} />)
        expect(container.querySelector('h1')!.textContent).toBe('live.nordlys.agency')
        expect(container.textContent).toContain('Also answers')
        await menu('More about live.nordlys.agency')
        await click(item('Remove'))
        expect(onRemove).not.toHaveBeenCalled()
        await click(lastButton('Remove'))
        expect(onRemove).toHaveBeenCalledTimes(1)
    })

    describe('emails', () => {
        const pending: ConsoleEmailDomain = {
            domain: 'mail.nordlys.agency',
            address: 'hey@mail.nordlys.agency',
            status: 'pending',
            error: null,
            records: [
                { type: 'TXT', name: 'resend._domainkey.mail', value: 'p=MIGf', priority: null },
                { type: 'MX', name: 'send.mail', value: 'feedback-smtp.eu-west-1.amazonses.com', priority: 10 },
            ],
            lastCheckedAt: null,
        }
        const emails = (email: ConsoleEmailSending, handlers = {}, block: 'ownerOnly' | null = null) => (
            <DomainsView {...sending(email, handlers)} brand={BRAND} defaultHostname="nordlys.rerun.work" domains={[]} checkingId={null} block={block} onAdd={vi.fn(ok)} onCheck={noop} onRemove={noop} />
        )

        it('shows the shared address they leave from, and adds a domain of their own', async () => {
            const onSetEmail = vi.fn(ok)
            await render(emails(SHARED, { onSetEmail }))
            expect(container.textContent).toContain('hey@rerun.work')
            expect(container.textContent).toContain('Shared address')
            await click(button('Use your domain'))
            await type('#organization-hostname', 'nordlys.agency')
            await submit()
            expect(onSetEmail).not.toHaveBeenCalled()
            expect(document.body.textContent).toContain('Use a subdomain, like mail.nordlys.agency')
            await type('#organization-hostname', 'Mail.Nordlys.agency')
            await submit()
            expect(onSetEmail).toHaveBeenCalledWith('mail.nordlys.agency')
        })

        it('shows the records to publish, the priority of the MX, and a check, until Resend verified it', async () => {
            const onCheckEmail = vi.fn()
            await render(emails({ ...SHARED, domain: { ...pending, error: 'The records are not there yet.' } }, { onCheckEmail }))
            expect(container.textContent).toContain('Sending from mail.nordlys.agency')
            expect(container.textContent).toContain('The records are not there yet.')
            expect(container.textContent).toContain('Priority 10')
            expect(container.textContent).toContain('Your emails leave from hey@mail.nordlys.agency')
            expect(buttons().some(candidate => candidate.textContent === 'Use your domain')).toBe(false)
            await click(button('Check now'))
            expect(onCheckEmail).toHaveBeenCalledOnce()
        })

        it('sends from the verified domain, and gives it up after a confirmation', async () => {
            const onRemoveEmail = vi.fn()
            await render(emails({ domain: { ...pending, status: 'verified', records: [] }, address: 'hey@mail.nordlys.agency', available: true }, { onRemoveEmail }))
            expect(container.textContent).toContain('hey@mail.nordlys.agency')
            expect(container.textContent).toContain('Your domain')
            expect(container.textContent).not.toContain('Sending from')
            await menu('More about mail.nordlys.agency')
            await click(item('Remove'))
            expect(document.body.textContent).toContain('Your emails go back to the shared address.')
            await click(lastButton('Remove'))
            expect(onRemoveEmail).toHaveBeenCalledOnce()
        })

        it('says why a domain cannot be added, to an admin and where it is not offered', async () => {
            await render(emails(SHARED, {}, 'ownerOnly'))
            expect(await reasonOf(button('Use your domain'))).toBe('Only an owner can do this')
            await render(emails({ ...SHARED, available: false }))
            expect(await reasonOf(button('Use your domain'))).toBe('Sending domains are not available here.')
        })
    })

    describe('coworker addresses', () => {
        const SHARED_COWORKERS: ConsoleCoworkerEmail = { domain: null, current: 'teamhq.cloud', available: true }
        const coworkers = (coworkerEmail: ConsoleCoworkerEmail | null, handlers = {}) => (
            <DomainsView {...sending()} coworkerEmail={coworkerEmail} {...handlers} brand={BRAND} defaultHostname="nordlys.teamhq.cloud" domains={[]} checkingId={null} block={null} onAdd={vi.fn(ok)} onCheck={noop} onRemove={noop} />
        )
        const waiting: ConsoleEmailDomain = {
            domain: 'agents.nordlys.agency',
            address: 'hey@agents.nordlys.agency',
            status: 'pending',
            error: null,
            records: [{ type: 'MX', name: 'agents', value: 'receive-euw1.forge.rmta.net', priority: 10 }],
            lastCheckedAt: null,
        }

        it('shows the shared domain they are on, and adds a subdomain of their own', async () => {
            const onSetCoworkerEmail = vi.fn(ok)
            await render(coworkers(SHARED_COWORKERS, { onSetCoworkerEmail }))
            expect(container.textContent).toContain('Coworker addresses')
            expect(container.textContent).toContain('@teamhq.cloud')
            expect(container.textContent).toContain('Shared domain')
            await click(buttons().filter(candidate => candidate.textContent === 'Use your domain')[1])
            await type('#organization-hostname', 'nordlys.agency')
            await submit()
            expect(document.body.textContent).toContain('Use a subdomain, like agents.nordlys.agency')
            await type('#organization-hostname', 'agents.nordlys.agency')
            await submit()
            expect(onSetCoworkerEmail).toHaveBeenCalledWith('agents.nordlys.agency')
        })

        it('shows the MX to publish until Resend verified it, then the domain as theirs', async () => {
            const onCheckCoworkerEmail = vi.fn()
            await render(coworkers({ ...SHARED_COWORKERS, domain: waiting }, { onCheckCoworkerEmail }))
            expect(container.textContent).toContain('Moving to agents.nordlys.agency')
            expect(container.textContent).toContain('receive-euw1.forge.rmta.net')
            expect(container.textContent).toContain("Your coworkers' addresses end with @agents.nordlys.agency")
            await click(lastButton('Check now'))
            expect(onCheckCoworkerEmail).toHaveBeenCalledOnce()

            await render(coworkers({ domain: { ...waiting, status: 'verified', records: [] }, current: 'agents.nordlys.agency', available: true }))
            expect(container.textContent).toContain('@agents.nordlys.agency')
            expect(container.textContent).not.toContain('Moving to')
        })

        it('is not there where coworkers have no address', async () => {
            await render(coworkers(null))
            expect(container.textContent).not.toContain('Coworker addresses')
        })
    })
})
