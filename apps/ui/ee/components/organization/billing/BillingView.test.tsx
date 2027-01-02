// @vitest-environment happy-dom
import { RERUN_BRAND, type Brand, type OrganizationPaymentsPage } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OrganizationBilling } from '@/ee/services/organization-billing.service'

import { button, mountsConsoleView, render, text } from '../console-view.harness'
import type { StripeBilling } from './useBillingFacts'

vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization/billing', useSearchParams: () => new URLSearchParams() }))
vi.mock('@rerun/analytics/client', async original => ({ ...(await original<object>()), track: vi.fn() }))

const { track } = await import('@rerun/analytics/client')
const { BillingView } = await import('./BillingView')

mountsConsoleView()

const BRAND: Brand = { ...RERUN_BRAND, organizationId: 'o1', name: 'Nordlys' }
const NO_PAYMENT: OrganizationPaymentsPage = { payments: [], next: null }

const stripe = (overrides: Partial<StripeBilling> = {}): StripeBilling => ({
    mode: 'stripe',
    status: 'active',
    currency: 'usd',
    prorated: false,
    seats: 10,
    billedSeats: overrides.seats ?? 10,
    activeWorkspaces: 7,
    workspaceCents: 1500,
    priceTiers: [{ up_to: 'inf', unit_amount: 1500 }],
    proAppsCents: 0,
    machinesCents: 0,
    monthlyCents: 15_000,
    pendingCents: 0,
    periodEnd: '2027-01-01T00:00:00.000Z',
    trialEndsAt: null,
    cancelAt: null,
    endedAt: null,
    deletionAt: null,
    scheduledSeats: null,
    pendingCurrency: null,
    currencyLock: null,
    autoTopUp: { enabled: false, pausedAt: null, threshold: 2, batch: 5, max: 30 },
    invoiceUrl: null,
    card: { kind: 'card', brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
    ...overrides,
})
const TRIAL = { status: 'trialing', seats: 12, activeWorkspaces: 1, monthlyCents: 18_000, trialEndsAt: '2026-12-19T12:00:00.000Z' } as const
const ENDED = { status: 'ended', endedAt: '2026-12-01T00:00:00.000Z', deletionAt: '2027-03-01T00:00:00.000Z' } as const
const CUT = { scheduledSeats: { seats: 7, date: '2027-01-01T00:00:00.000Z' } }

const props = () => ({
    brand: BRAND,
    clients: [],
    viewerEmail: null,
    block: null,
    actions: { pending: null, onPortal: vi.fn(), onKeep: vi.fn(), onRenew: vi.fn(), onKeepSeats: vi.fn() },
    onQuote: vi.fn(),
    onChangeSeats: vi.fn(async () => ({ ok: true as const })),
    onAutoTopUp: vi.fn(async () => ({ ok: true as const })),
    onCurrency: vi.fn(async () => ({ ok: true as const })),
    loadPayments: vi.fn(async () => NO_PAYMENT),
})
type Props = Omit<Parameters<typeof BillingView>[0], 'billing'>

async function show(billing: OrganizationBilling, overrides: Partial<Props> = {}) {
    const given = { ...props(), ...overrides }
    await render(<BillingView billing={billing} {...given} />)
    return given
}

const click = (name: string) => act(async () => button(name)!.click())
const link = (name: string) => [...document.querySelectorAll('a')].find(candidate => candidate.textContent?.trim() === name)
const quoted = () => act(async () => new Promise(resolve => setTimeout(resolve, 400)))

beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T12:00:00.000Z') })
    vi.mocked(track).mockClear()
})

describe('a plan that runs', () => {
    it('shows what it pays, when it renews, the places it holds and the card', async () => {
        await show(stripe())
        expect(text()).toContain('$150 per month')
        expect(text()).toContain('10 client workspaces')
        expect(text()).toContain('7 of 10')
        expect(text()).toContain('7 running, archived ones aside · 3 left')
        expect(text()).toContain('Renews on')
        expect(text()).toContain('Visa ending in 4242')
        expect(text()).toContain('Per month, taxes excluded')
        expect(track).toHaveBeenCalledWith('org_billing_viewed', { state: 'active' })
    })

    it('splits the invoice between its workspaces, the Pro apps and the larger machines it gives', async () => {
        await show(stripe({ proAppsCents: 900, machinesCents: 2_000, monthlyCents: 17_900 }))
        expect(text()).toContain('$179 per month')
        expect(text()).toContain('Pro apps$9')
        expect(text()).toContain('Larger machines$20')
        expect(text()).toContain('$15 per workspace, $9 for Pro apps and $20 for larger machines')
    })

    it('says no amount rather than a wrong one when Stripe did not tell the price', async () => {
        await show(stripe({ priceTiers: null, workspaceCents: null, monthlyCents: null }))
        expect(text()).toContain('10 client workspaces')
        expect(text()).not.toMatch(/\$\d/)
        expect(text()).not.toContain('per month')
    })

    it('shows every amount in the currency it pays in', async () => {
        await show(stripe({ currency: 'eur' }))
        expect(text()).toContain('€150 per month')
        expect(text()).not.toMatch(/\$\d/)
    })

    it('opens the portal from the card', async () => {
        const { actions } = await show(stripe())
        await click('Card and invoices')
        expect(actions.onPortal).toHaveBeenCalledOnce()
        expect(track).toHaveBeenCalledWith('org_billing_portal_opened', { from: 'card_tile' })
    })

    it('charges the lower count from the day it applies, and drops the cut', async () => {
        const { actions } = await show(stripe(CUT))
        expect(text()).toContain('$150 per month')
        expect(text()).toContain('7 workspaces from')
        expect(text()).toContain('Per month, taxes excluded$105')
        await click('Keep 10')
        expect(actions.onKeepSeats).toHaveBeenCalledOnce()
    })

    it('buys more at the price of its own grid, and never goes under what runs', async () => {
        const onQuote = vi.fn(async (seats: number) => ({ ok: true as const, quote: { seats, direction: 'up' as const, endsTrial: false, currency: 'usd' as const, dueNowCents: 700, nextMonthlyCents: 16_500, periodEnd: null } }))
        const { onChangeSeats } = await show(stripe({ activeWorkspaces: 10 }), { onQuote })
        await click('Change')
        expect(button('One workspace less')!.disabled).toBe(true)
        expect(text()).toContain('You run 10 workspaces: archive some to go lower.')
        await click('One workspace more')
        await quoted()
        expect(onQuote).toHaveBeenCalledWith(11)
        await click('Pay $7')
        expect(onChangeSeats).toHaveBeenCalledExactlyOnceWith(11)
        expect(track).toHaveBeenCalledWith('org_billing_seats_changed', { from: 10, to: 11, ends_trial: false })
    })

    it('keeps the dialog open with the reason of a refusal', async () => {
        const onQuote = vi.fn(async (seats: number) => ({ ok: true as const, quote: { seats, direction: 'up' as const, endsTrial: false, currency: 'usd' as const, dueNowCents: 700, nextMonthlyCents: 16_500, periodEnd: null } }))
        const onChangeSeats = vi.fn(async () => ({ ok: false as const, code: 'generic' as const }))
        await show(stripe(), { onQuote, onChangeSeats })
        await click('Change')
        await click('One workspace more')
        await quoted()
        await click('Pay $7')
        expect(document.querySelector('form [role="alert"]')?.textContent).toBeTruthy()
        expect(track).not.toHaveBeenCalledWith('org_billing_seats_changed', expect.anything())
    })
})

describe('the auto top-up', () => {
    const ON = { enabled: true, pausedAt: null, threshold: 2, batch: 5, max: 30 }

    it('goes off on the rule it had, not on what was typed', async () => {
        const { onAutoTopUp } = await show(stripe({ activeWorkspaces: 5, autoTopUp: ON }))
        await click('Edit')
        await click('Buy: one more')
        await click('Turn off')
        expect(onAutoTopUp).toHaveBeenCalledExactlyOnceWith({ enabled: false, threshold: 2, batch: 5, max: 30 })
    })

    it('goes on, saying what it buys at once', async () => {
        const onQuote = vi.fn(async () => ({ ok: true as const, quote: { seats: 15, direction: 'up' as const, endsTrial: false, currency: 'usd' as const, dueNowCents: 4_000, nextMonthlyCents: 22_500, periodEnd: null } }))
        const { onAutoTopUp } = await show(stripe({ activeWorkspaces: 9 }), { onQuote })
        await click('Set up')
        await quoted()
        expect(onQuote).toHaveBeenCalledWith(15)
        await click('Turn on and pay $40')
        expect(onAutoTopUp).toHaveBeenCalledExactlyOnceWith({ enabled: true, threshold: 2, batch: 5, max: 30 })
    })

    it('says when it is paused', async () => {
        await show(stripe({ autoTopUp: { ...ON, pausedAt: '2026-12-09T00:00:00.000Z' } }))
        expect(text()).toContain('Paused')
    })
})

describe('the free trial', () => {
    it('counts its days down and opens the payment that ends it, on the workspaces it chose', async () => {
        const onQuote = vi.fn(async () => ({ ok: true as const, quote: { seats: 12, direction: 'up' as const, endsTrial: true, currency: 'usd' as const, dueNowCents: 21_600, nextMonthlyCents: 18_000, periodEnd: null } }))
        const { onChangeSeats } = await show(stripe(TRIAL), { onQuote })
        expect(text()).toContain('9 days left')
        expect(text()).toContain('then $180 per month')
        expect(text()).toContain('Your first invoice')
        expect(text()).toContain('Open your 12 client workspaces today')
        expect(button('Set up')).toBeUndefined()
        await click('Pay now')
        await quoted()
        expect(onQuote).toHaveBeenCalledWith(12)
        expect(text()).toContain('Your free trial ends now: $216 is charged today')
        await click('Pay $216')
        expect(onChangeSeats).toHaveBeenCalledExactlyOnceWith(12)
        expect(track).toHaveBeenCalledWith('org_billing_seats_changed', { from: 12, to: 12, ends_trial: true })
    })

    it('does not pay for a suspended organization', async () => {
        const { onQuote } = await show(stripe(TRIAL), { block: 'suspended' })
        await click('Pay now')
        expect(document.querySelector('[role="dialog"]')).toBeNull()
        expect(onQuote).not.toHaveBeenCalled()
    })
})

describe('a plan paid with Link', () => {
    it('names Link where a card would be', async () => {
        await show(stripe({ card: { kind: 'link', email: 'ada@example.com' } }))
        expect(text()).toContain('to Link.')
        expect(text()).toContain('ada@example.com')
        expect(text()).not.toContain('No card on file')
    })
})

describe('a plan with nothing to charge yet', () => {
    it('starts with the first client, without a card, a history or an amount', async () => {
        const { loadPayments } = await show(stripe({ status: 'notStarted', seats: 5, activeWorkspaces: 0, periodEnd: null, card: null, monthlyCents: 7_500 }))
        expect(text()).toContain('Not started')
        expect(text()).toContain('No plan yet, and nothing to pay.')
        expect(link('Set up your first client')?.getAttribute('href')).toBe('/organization/workspaces/new')
        expect(text()).not.toMatch(/\$\d/)
        expect(text()).not.toContain('Payment history')
        expect(loadPayments).not.toHaveBeenCalled()
    })
})

describe('a payment that did not go through', () => {
    it('offers only the invoice after a refused first payment', async () => {
        await show(stripe({ status: 'paymentDue', invoiceUrl: 'https://invoice.test/first' }))
        expect(text()).toContain('Your client workspaces are stopped until your first payment goes through.')
        expect(link('Pay the invoice')?.getAttribute('href')).toBe('https://invoice.test/first')
        expect(button('Subscribe again')).toBeUndefined()
        expect(button('Pay now')).toBeUndefined()
    })

    it('opens the portal when Stripe gave no page to pay on', async () => {
        const { actions } = await show(stripe({ status: 'paymentDue' }))
        await click('Pay the invoice')
        expect(actions.onPortal).toHaveBeenCalledOnce()
    })

    it('says what to settle before the workspaces change, rather than change them', async () => {
        const { actions } = await show(stripe({ status: 'past_due', invoiceUrl: 'https://invoice.test/renewal', ...CUT }))
        expect(text()).toContain('Payment due')
        await click('Keep 10')
        expect(actions.onKeepSeats).not.toHaveBeenCalled()
        expect(text()).toContain('Pay the failed invoice first')
        await click('Change')
        expect(document.querySelector('[role="dialog"]')).toBeNull()
    })
})

describe('a plan that stops', () => {
    it('takes a cancellation back', async () => {
        const { actions } = await show(stripe({ status: 'canceling', cancelAt: '2027-01-01T00:00:00.000Z' }))
        expect(text()).toContain('No upcoming invoice')
        await click('Keep my subscription')
        expect(actions.onKeep).toHaveBeenCalledOnce()
    })

    it('subscribes an ended organization again for every workspace it kept', async () => {
        const { actions } = await show(stripe({ ...ENDED, seats: 6, activeWorkspaces: 8 }))
        expect(text()).toContain('Deleted on')
        await click('Subscribe again')
        expect(actions.onRenew).toHaveBeenCalledExactlyOnceWith(8)
    })

    it('offers no way to pay a suspension by Rerun away', async () => {
        await show(stripe({ ...ENDED, heldByRerun: true }), { block: 'suspended' })
        expect(button('Subscribe again')).toBeUndefined()
        await click('Change')
        expect(button('Subscribe again')).toBeUndefined()
        expect(text()).toContain('suspended')
    })
})

it('says an organization billed by hand is, and reads no payment', async () => {
    const { loadPayments } = await show({ mode: 'manual' })
    expect(text()).toContain('Billed by our team')
    expect(document.querySelector('a[href="mailto:help@rerun.build"]')).toBeTruthy()
    expect(loadPayments).not.toHaveBeenCalled()
    expect(track).toHaveBeenCalledWith('org_billing_viewed', { state: 'manual' })
})

describe('a plan billed on the workspaces that run', () => {
    const PRORATED = { prorated: true, seats: 300, billedSeats: 12, activeWorkspaces: 12, monthlyCents: 18_000, pendingCents: 3_550, currencyLock: 'prorated', autoTopUp: null } as const

    it('shows the price of what runs, and what the month changed on the next invoice', async () => {
        await show(stripe(PRORATED))
        expect(text()).toContain('$180 per month')
        expect(text()).toContain('12 client workspaces')
        expect(text()).toContain('Change to your plan')
        expect(text()).toContain('Adjusted for the rest of the month')
        expect(text()).toContain('$35.50')
        expect(text()).toContain('Next payment$215.50')
        expect(text()).toContain('12 of 300')
    })

    it('has no place to buy, give up or top up', async () => {
        await show(stripe(PRORATED))
        expect(button('Change')).toBeFalsy()
        expect(text()).not.toContain('Auto top-up')
    })

    it('keeps the dialog of a page opened before, to say the refusal', async () => {
        const given = { ...props(), onQuote: vi.fn(async () => ({ ok: true as const, quote: { seats: 11, direction: 'up' as const, endsTrial: false, currency: 'usd' as const, dueNowCents: 700, nextMonthlyCents: 16_500, periodEnd: null } })) }
        const onChangeSeats = vi.fn(async () => {
            await render(<BillingView billing={stripe(PRORATED)} {...given} onChangeSeats={onChangeSeats} />)
            return { ok: false as const, error: 'Your plan is billed by our team.' }
        })
        await show(stripe(), { ...given, onChangeSeats })
        await click('Change')
        await click('One workspace more')
        await quoted()
        await act(async () => document.querySelector('form')!.requestSubmit())
        expect(onChangeSeats).toHaveBeenCalledWith(11)
        expect(document.querySelector('form [role="alert"]')?.textContent).toContain('billed by our team')
        await click('Cancel')
        expect(document.querySelector('form')).toBeNull()
        expect(button('Change')).toBeFalsy()
    })

    it('says no next amount when Stripe did not tell what waits', async () => {
        await show(stripe({ ...PRORATED, pendingCents: null }))
        expect(text()).toContain('12 client workspaces')
        expect(text()).not.toContain('Next payment$')
    })
})
