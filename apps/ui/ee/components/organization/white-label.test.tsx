// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { mountsConsoleView, button, render, text } from './console-view.harness'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization', useSearchParams: () => new URLSearchParams() }))

const { BillingView } = await import('./BillingView')

mountsConsoleView()

describe('the console’s Billing', () => {
    const stripe = (overrides: Partial<Extract<OrganizationBilling, { mode: 'stripe' }>> = {}): OrganizationBilling => ({
        mode: 'stripe',
        status: 'active',
        currency: 'usd',
        pendingCurrency: null,
        currencyLock: null,
        seats: 10,
        activeWorkspaces: 7,
        workspaceCents: 1500,
        priceTiers: [{ up_to: 'inf', unit_amount: 1500 }],
        proAppsCents: 0,
        machinesCents: 0,
        monthlyCents: 15_000,
        periodEnd: '2027-01-01T00:00:00.000Z',
        trialEndsAt: null,
        cancelAt: null,
        endedAt: null,
        deletionAt: null,
        scheduledSeats: null,
        autoTopUp: { enabled: false, pausedAt: null, threshold: 2, batch: 5, max: 30 },
        card: { brand: 'visa', last4: '4242', expMonth: 1, expYear: 2030 },
        ...overrides,
    })
    const handlers = () => ({ onQuote: vi.fn(), onChangeSeats: vi.fn(), onPortal: vi.fn(async () => ({ ok: true as const })), onKeep: vi.fn(async () => ({ ok: true as const })), onRenew: vi.fn(async () => ({ ok: true as const })), onKeepSeats: vi.fn(async () => ({ ok: true as const })), onAutoTopUp: vi.fn(async () => ({ ok: true as const })), onCurrency: vi.fn(async () => ({ ok: true as const })) })

    it('shows what it pays, when it renews and the card', async () => {
        await render(<BillingView billing={stripe()} block={null} {...handlers()} />)
        expect(text()).toContain('10 client workspaces')
        expect(text()).toContain('7 running, archived ones aside · 3 left')
        expect(text()).toContain('$150 per month')
        expect(text()).toContain('Renews on')
        expect(text()).toContain('Visa ending in 4242')
        expect(button('Change')!.disabled).toBe(false)
    })

    it('splits the total between its workspaces and the Pro apps accounts it gives', async () => {
        await render(<BillingView billing={stripe({ proAppsCents: 2_700, monthlyCents: 17_700 })} block={null} {...handlers()} />)
        expect(text()).toContain('$177 per month')
        expect(text()).toContain('$15 per workspace and $27 for Pro apps')
    })

    it('adds the larger machines of its workspaces to the split', async () => {
        await render(<BillingView billing={stripe({ machinesCents: 9_000, monthlyCents: 24_000 })} block={null} {...handlers()} />)
        expect(text()).toContain('$15 per workspace and $90 for larger machines')
        await render(<BillingView billing={stripe({ proAppsCents: 900, machinesCents: 2_000, monthlyCents: 17_900 })} block={null} {...handlers()} />)
        expect(text()).toContain('$15 per workspace, $9 for Pro apps and $20 for larger machines')
    })

    it('says no amount rather than a wrong one when Stripe did not tell the price', async () => {
        await render(<BillingView billing={stripe({ priceTiers: null, workspaceCents: null, monthlyCents: null })} block={null} {...handlers()} />)
        expect(text()).toContain('10 client workspaces')
        expect(text()).not.toContain('per month')
        expect(button('Change')!.disabled).toBe(false)
    })

    it('says an organization billed by hand is', async () => {
        await render(<BillingView billing={{ mode: 'manual' }} block={null} {...handlers()} />)
        expect(text()).toContain('Billed by our team')
        expect(document.querySelector('a[href="mailto:help@rerun.build"]')).toBeTruthy()
    })

    it('greys the change out while a payment is due, with why', async () => {
        await render(<BillingView billing={stripe({ status: 'past_due' })} block={null} {...handlers()} />)
        expect(button('Change')!.disabled).toBe(true)
        expect(text()).toContain('Payment due')
    })

    it('says when the trial ends and opens the payment that ends it, on the workspaces it chose', async () => {
        const actions = { ...handlers(), onQuote: vi.fn(async () => ({ ok: true as const, quote: { currency: 'usd' as const, seats: 12, direction: 'up' as const, endsTrial: true, dueNowCents: 21_600, nextMonthlyCents: 21_600, periodEnd: null } })) }
        await render(<BillingView billing={stripe({ status: 'trialing', seats: 12, activeWorkspaces: 1, trialEndsAt: '2026-12-19T00:00:00.000Z' })} block={null} {...actions} />)
        expect(text()).toContain('Free trial until')
        expect(text()).toContain('Open your 12 client workspaces today')
        await act(async () => button('Pay now')!.click())
        await act(async () => new Promise(resolve => setTimeout(resolve, 400)))
        expect(actions.onQuote).toHaveBeenCalledWith(12)
        expect(text()).toContain('Your free trial ends now: $216 is charged today')
        expect(button('Pay $216')!.disabled).toBe(false)
    })

    it('shows the cut to come, and drops it', async () => {
        const actions = handlers()
        await render(<BillingView billing={stripe({ scheduledSeats: { seats: 7, date: '2027-01-01T00:00:00.000Z' } })} block={null} {...actions} />)
        expect(text()).toContain('10 client workspaces')
        expect(text()).toContain('$105 per month')
        await act(async () => button('Keep 10')!.click())
        expect(actions.onKeepSeats).toHaveBeenCalledOnce()
    })

    it('keeps the cut to come out of reach while a payment is due', async () => {
        await render(<BillingView billing={stripe({ status: 'past_due', scheduledSeats: { seats: 7, date: '2027-01-01T00:00:00.000Z' } })} block={null} {...handlers()} />)
        expect(button('Keep 10')!.disabled).toBe(true)
    })

    it('turns the auto top-up off on the rule it had, not on what was typed', async () => {
        const actions = handlers()
        await render(<BillingView billing={stripe({ activeWorkspaces: 5, autoTopUp: { enabled: true, pausedAt: null, threshold: 2, batch: 5, max: 30 } })} block={null} {...actions} />)
        await act(async () => button('Edit')!.click())
        await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Buy: one more"]')!.click())
        await act(async () => button('Turn off')!.click())
        expect(actions.onAutoTopUp).toHaveBeenCalledExactlyOnceWith({ enabled: false, threshold: 2, batch: 5, max: 30 })
    })

    it('turns the auto top-up on, saying what it buys at once', async () => {
        const actions = { ...handlers(), onQuote: vi.fn(async () => ({ ok: true as const, quote: { currency: 'usd' as const, seats: 15, direction: 'up' as const, endsTrial: false, dueNowCents: 4_000, nextMonthlyCents: 22_500, periodEnd: null } })) }
        await render(<BillingView billing={stripe({ activeWorkspaces: 9 })} block={null} {...actions} />)
        await act(async () => button('Set up')!.click())
        await act(async () => new Promise(resolve => setTimeout(resolve, 400)))
        expect(actions.onQuote).toHaveBeenCalledWith(15)
        await act(async () => button('Turn on and pay $40')!.click())
        expect(actions.onAutoTopUp).toHaveBeenCalledExactlyOnceWith({ enabled: true, threshold: 2, batch: 5, max: 30 })
    })

    it('says when the auto top-up is paused, and keeps it closed during the trial', async () => {
        await render(<BillingView billing={stripe({ autoTopUp: { enabled: true, pausedAt: '2026-12-20T00:00:00.000Z', threshold: 2, batch: 5, max: 30 } })} block={null} {...handlers()} />)
        expect(text()).toContain('Paused')
        await render(<BillingView billing={stripe({ status: 'trialing', trialEndsAt: '2026-12-19T00:00:00.000Z' })} block={null} {...handlers()} />)
        expect(button('Set up')!.disabled).toBe(true)
    })

    it('takes a cancellation back', async () => {
        const actions = handlers()
        await render(<BillingView billing={stripe({ status: 'canceling', cancelAt: '2027-01-01T00:00:00.000Z' })} block={null} {...actions} />)
        await act(async () => button('Keep my subscription')!.click())
        expect(actions.onKeep).toHaveBeenCalledOnce()
    })

    it('subscribes an ended organization again for every workspace it kept', async () => {
        const actions = handlers()
        await render(<BillingView billing={stripe({ status: 'ended', seats: 6, activeWorkspaces: 8, endedAt: '2026-12-01T00:00:00.000Z', deletionAt: '2027-03-01T00:00:00.000Z' })} block={null} {...actions} />)
        expect(text()).toContain('Deleted on')
        await act(async () => button('Subscribe again')!.click())
        expect(actions.onRenew).toHaveBeenCalledExactlyOnceWith(8)
    })

    it('greys Subscribe again out while Rerun holds the organization', async () => {
        const actions = handlers()
        await render(<BillingView billing={stripe({ status: 'ended', endedAt: '2026-12-01T00:00:00.000Z', deletionAt: '2027-03-01T00:00:00.000Z', heldByRerun: true })} block="suspended" {...actions} />)
        expect(button('Subscribe again')!.disabled).toBe(true)
        await act(async () => button('Subscribe again')!.click())
        expect(actions.onRenew).not.toHaveBeenCalled()
    })
})
