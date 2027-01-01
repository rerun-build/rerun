// @vitest-environment happy-dom
import type { OrganizationPayment, OrganizationPaymentsPage } from '@rerun/contracts'
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, mountsConsoleView, render, text } from '../console-view.harness'
import { PaymentHistory } from './PaymentHistory'

mountsConsoleView()

const payment = (overrides: Partial<OrganizationPayment> = {}): OrganizationPayment => ({
    id: 'in_1',
    at: '2026-12-01T12:00:00.000Z',
    kind: 'payment',
    what: { kind: 'plan', workspaces: 10, from: '2026-12-01T12:00:00.000Z', to: '2027-01-01T12:00:00.000Z', proApps: true, machines: false },
    cents: 18_000,
    currency: 'usd',
    status: 'paid',
    card: { brand: 'visa', last4: '4242' },
    retryAt: null,
    documentUrl: 'https://invoice.test/in_1.pdf',
    payUrl: null,
    ...overrides,
})
const page = (payments: OrganizationPayment[], next: string | null = null): OrganizationPaymentsPage => ({ payments, next })
const show = (load: (cursor: string | null) => Promise<OrganizationPaymentsPage>, upcoming: Parameters<typeof PaymentHistory>[0]['upcoming'] = null) => render(<PaymentHistory version="a" upcoming={upcoming} load={load} onPortal={() => {}} />)
const click = (name: string) => act(async () => button(name)!.click())
const table = () => document.querySelector('table')!
const hrefs = () => [...table().querySelectorAll('a')].map(link => link.getAttribute('href'))

describe('the payment history', () => {
    it('names each payment, with what was charged and its invoice', async () => {
        await show(async () => page([payment(), payment({ id: 'in_2', what: { kind: 'credits', credits: 10_000 }, cents: 11_700, documentUrl: 'https://invoice.test/in_2.pdf' })]))
        expect(table().textContent).toContain('December plan')
        expect(table().textContent).toContain('10 client workspaces, Pro apps')
        expect(table().textContent).toContain('Visa ending in 4242')
        expect(table().textContent).toContain('$180')
        expect(table().textContent).toContain('Bought 10,000 credits')
        expect(table().textContent).toContain('$117')
        expect(hrefs()).toEqual(['https://invoice.test/in_1.pdf', 'https://invoice.test/in_2.pdf'])
    })

    it('shows money given back as such', async () => {
        await show(async () => page([payment({ id: 're_1', kind: 'refund', what: { kind: 'credits', credits: 10_000 }, cents: -11_700, status: 'refunded' }), payment({ id: 'cn_1', kind: 'credit', cents: -3_000, status: 'credited' })]))
        expect(table().textContent).toContain('Refund: credits')
        expect(table().textContent).toMatch(/[-−]\$117/)
        expect(table().textContent).toContain('Credit note: plan')
    })

    it('pays a refused payment from its line', async () => {
        await show(async () => page([payment({ status: 'failed', payUrl: 'https://invoice.test/pay' })]))
        expect(table().textContent).toContain('Card refused. Pay it to keep your client workspaces.')
        expect(hrefs()).toEqual(['https://invoice.test/pay'])
    })

    it('puts the payment to come first, taxes excluded', async () => {
        await show(async () => page([payment()]), { at: '2027-01-01T12:00:00.000Z', cents: 15_000, currency: 'usd', seats: 10, afterTrial: false })
        const [, first] = table().querySelectorAll('tr')
        expect(first.textContent).toContain('Next payment')
        expect(first.textContent).toContain('$150')
        expect(first.textContent).toContain('taxes excluded')
    })

    it('adds the older ones under the ones shown', async () => {
        const load = vi.fn(async (cursor: string | null) => (cursor ? page([payment({ id: 'in_0', cents: 9_900 })]) : page([payment()], 'older')))
        await show(load)
        await click('Show more')
        expect(load).toHaveBeenLastCalledWith('older')
        expect(table().textContent).toContain('$180')
        expect(table().textContent).toContain('$99')
        expect(button('Show more')).toBeUndefined()
    })

    it('says it failed, never that nothing was paid, and reads again', async () => {
        const load = vi.fn<(cursor: string | null) => Promise<OrganizationPaymentsPage>>().mockRejectedValueOnce(new Error('stripe')).mockResolvedValue(page([payment()]))
        await show(load)
        expect(text()).not.toContain('Your payments show here.')
        await click('Try again')
        expect(table().textContent).toContain('$180')
    })

    it('waits without calling it empty, then says when it is', async () => {
        let answer: (value: OrganizationPaymentsPage) => void = () => {}
        await show(() => new Promise(resolve => (answer = resolve)))
        expect(text()).not.toContain('Your payments show here.')
        await act(async () => answer(page([])))
        expect(text()).toContain('Your payments show here.')
    })
})
