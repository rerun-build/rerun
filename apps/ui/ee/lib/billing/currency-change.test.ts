import type Stripe from 'stripe'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { currencyLockOf, isPaidTimeLine, paidItemMetadata, pendingCurrencyChange, replacedInAnotherCurrency, replacedMetadata, replacementMetadata, trialStartOf, wasAlreadyBilled, withoutReplacedMark, withPaidTime } from './currency-change'

const NOW = new Date('2027-01-16T00:00:00.000Z')
const PERIOD_START = Date.parse('2027-01-01T00:00:00.000Z') / 1000
const PERIOD_END = Date.parse('2027-02-01T00:00:00.000Z') / 1000

const item = (over: Record<string, unknown> = {}) => ({ id: 'si_base', quantity: 1, metadata: {}, current_period_end: PERIOD_END, price: { id: 'price_base', active: true, product: 'prod_base', recurring: { interval: 'month', interval_count: 1 } }, ...over })

const subscription = ({ items = [item()], ...over }: Record<string, unknown> & { items?: ReturnType<typeof item>[] } = {}) => ({ id: 'sub_1', status: 'active', currency: 'usd', metadata: { workspace_id: '7' }, discounts: [], latest_invoice: { status: 'paid' }, trial_start: null, items: { data: items }, ...over }) as unknown as Stripe.Subscription

const coupon = (over: Record<string, unknown>) => ({ discounts: [{ source: { coupon: { duration: 'forever', valid: true, percent_off: null, currency: 'usd', amount_off: 500, ...over } } }] })

describe('currencyLockOf', () => {
    it('lets a plan in good standing change, on trial or paid', () => {
        expect(currencyLockOf(subscription(), 'eur')).toBeNull()
        expect(currencyLockOf(subscription({ status: 'trialing' }), 'eur')).toBeNull()
    })

    it.each([
        ['pastDue', { status: 'past_due' }],
        ['paused', { pause_collection: { behavior: 'void' } }],
        ['canceling', { cancel_at_period_end: true }],
        ['canceling', { cancel_at: PERIOD_END }],
        ['scheduled', { schedule: 'sub_sched_1' }],
        ['pending', { pending_update: { expires_at: 1 } }],
        ['pending', { latest_invoice: { status: 'open' } }],
        ['discount', coupon({})],
        ['discount', coupon({ duration: 'once', percent_off: 20 })],
        ['oldPrice', { items: [item({ price: { id: 'price_base_legacy', active: false } })] }],
    ])('holds it back: %s', (lock, over) => {
        expect(currencyLockOf(subscription(over), 'eur')).toBe(lock)
    })

    it('carries a discount worth the same in the other currency', () => {
        expect(currencyLockOf(subscription(coupon({ percent_off: 20, amount_off: null, currency: null })), 'eur')).toBeNull()
        expect(currencyLockOf(subscription(coupon({ currency_options: { eur: { amount_off: 450 } } })), 'eur')).toBeNull()
    })
})

describe('the subscription that takes over', () => {
    it('says which one it replaces, what it was billed in and until when', () => {
        const metadata = replacementMetadata(subscription(), 'eur', PERIOD_END)
        expect(metadata).toMatchObject({ workspace_id: '7', replaces_subscription: 'sub_1' })
        const replacement = subscription({ currency: 'eur', metadata })
        expect(wasAlreadyBilled(replacement)).toBe(true)
        expect(pendingCurrencyChange(replacement, NOW)).toEqual({ from: 'usd', at: '2027-02-01T00:00:00.000Z' })
        expect(pendingCurrencyChange(replacement, new Date('2027-02-02T00:00:00.000Z'))).toBeNull()
    })

    it('has no change waiting once brought back to the currency of its invoices', () => {
        vi.useFakeTimers({ now: NOW })
        const there = subscription({ currency: 'eur', metadata: replacementMetadata(subscription(), 'eur', PERIOD_END) })
        const back = subscription({ metadata: replacementMetadata(there, 'usd', PERIOD_END) })
        expect(pendingCurrencyChange(back, NOW)).toBeNull()
        vi.useRealTimers()
    })

    it('keeps the day a running trial began, and is not billed yet', () => {
        const metadata = replacementMetadata(subscription({ status: 'trialing', trial_start: PERIOD_START }), 'eur', PERIOD_END)
        const replacement = subscription({ status: 'trialing', trial_start: PERIOD_START + 90_000, metadata })
        expect(trialStartOf(replacement)).toBe(PERIOD_START)
        expect(wasAlreadyBilled(replacement)).toBe(false)
    })

    it('never carries the mark of the one it replaces', () => {
        const marked = subscription({ metadata: { workspace_id: '7', ...replacedMetadata('eur') } })
        expect(withoutReplacedMark(marked).metadata).toEqual({ workspace_id: '7' })
        expect(replacementMetadata(marked, 'eur', PERIOD_END)).not.toHaveProperty('replaced_for_currency')
    })
})

describe('withPaidTime', () => {
    const halfway = new Date((PERIOD_START + (PERIOD_END - PERIOD_START) / 2) * 1000)
    const paid = (quantity = 1) => subscription({ currency: 'eur', items: [item({ quantity, metadata: { kept: 'yes', ...paidItemMetadata(PERIOD_END, 2700, quantity) } })] })

    it('takes off what the replaced subscription was paid for, for the time left', () => {
        const change = withPaidTime(paid(), [{ id: 'si_base', price: 'price_base_yearly' }], halfway)
        expect(change.invoiceItems.add_invoice_items).toEqual([{ price_data: { currency: 'eur', product: 'prod_base', unit_amount: -1350, tax_behavior: 'exclusive' }, quantity: 1 }])
        expect(change.previewItems.invoice_items).toEqual([expect.objectContaining({ amount: -1350, currency: 'eur' })])
        expect(change.startsNow).toEqual({ billing_cycle_anchor: 'now' })
        expect(change.items).toEqual([{ id: 'si_base', price: 'price_base_yearly', metadata: { kept: 'yes', paid_until: '', paid_cents: '', paid_quantity: '' } }])
    })

    it('counts only the places still held', () => {
        const lowered = subscription({ currency: 'eur', items: [item({ quantity: 5, metadata: paidItemMetadata(PERIOD_END, 18_000, 10) })] })
        expect(withPaidTime(lowered, [{ id: 'si_base', quantity: 12 }], halfway).previewItems.invoice_items).toEqual([expect.objectContaining({ amount: -4500 })])
    })

    it('changes nothing on a subscription that never changed currency, nor past the paid period', () => {
        const items = [{ id: 'si_base', quantity: 2 }]
        const untouched = { items, invoiceItems: {}, previewItems: {}, startsNow: {} }
        expect(withPaidTime(subscription(), items, halfway)).toEqual(untouched)
        expect(withPaidTime(paid(), items, new Date((PERIOD_END + 1) * 1000))).toEqual(untouched)
        expect(withPaidTime(paid(), [{ price: 'price_storage_pack', quantity: 1 }], halfway).invoiceItems).toEqual({})
    })

    it('is told apart from a proration on the invoice', () => {
        const line = (proration: boolean, amount = -1350) => ({ amount, parent: { type: 'invoice_item_details', invoice_item_details: { proration } } }) as unknown as Stripe.InvoiceLineItem
        expect(isPaidTimeLine(line(false))).toBe(true)
        expect(isPaidTimeLine(line(true))).toBe(false)
        expect(isPaidTimeLine(line(false, 900))).toBe(false)
    })
})

describe('replacedInAnotherCurrency', () => {
    beforeEach(() => void vi.useFakeTimers({ now: NOW }))
    afterEach(() => void vi.useRealTimers())

    const cancelled = (secondsAgo = 0) => subscription({ status: 'canceled', canceled_at: NOW.getTime() / 1000 - secondsAgo, metadata: replacedMetadata('eur') })

    it('is a real cancellation without the mark', async () => {
        await expect(replacedInAnotherCurrency(subscription({ status: 'canceled' }), async () => true)).resolves.toBe(false)
    })

    it('waits for the new subscription to be written', async () => {
        const held = vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false)
        const replaced = replacedInAnotherCurrency(cancelled(), held)
        await vi.advanceTimersByTimeAsync(1_000)
        await expect(replaced).resolves.toBe(true)
        expect(held).toHaveBeenCalledTimes(2)
    })

    it('asks Stripe to tell it again while the change may still be running, then takes it as real', async () => {
        const running = expect(replacedInAnotherCurrency(cancelled(), async () => true)).rejects.toThrow('changing currency')
        await vi.advanceTimersByTimeAsync(11_000)
        await running
        const dead = replacedInAnotherCurrency(cancelled(3_600), async () => true)
        await vi.advanceTimersByTimeAsync(11_000)
        await expect(dead).resolves.toBe(false)
    })
})
