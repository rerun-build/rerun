import { describe, expect, it } from 'vitest'
import { pickLifecycleEmail, type LifecycleSnapshot } from './decide'
import { ago, ahead, DAY, HOUR, NOW, sent, snapshot } from './decide.fixtures'

describe('trustpilot_invite', () => {
    const backOn = (count: number) => new Set(Array.from({ length: count }, (_, index) => ago(index * DAY).toISOString().slice(0, 10)))
    const customer = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(400 * DAY), activeDays: backOn(10), ...overrides })

    const PLANS = [
        ['monthly', (at: Date) => ({ planInterval: 'monthly' as const, firstPaidAt: at })],
        ['yearly', (at: Date) => ({ planInterval: 'yearly' as const, firstPaidAt: at })],
        ['lifetime', (at: Date) => ({ planInterval: 'lifetime' as const, lifetimeSince: at })],
    ] as const

    it.each(PLANS)('asks a %s customer from the 14th day, for a week', (_plan, since) => {
        expect(pickLifecycleEmail(customer(since(ago(14 * DAY - HOUR))), NOW)).toBeNull()
        expect(pickLifecycleEmail(customer(since(ago(14 * DAY))), NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail(customer(since(ago(20 * DAY))), NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail(customer(since(ago(22 * DAY))), NOW)?.sequenceKey).not.toBe('trustpilot_invite')
    })

    const due = customer({ planInterval: 'yearly', firstPaidAt: ago(15 * DAY) })

    it('asks a power user only: back on 8 days of the last 14, no payment declined this week', () => {
        expect(pickLifecycleEmail({ ...due, activeDays: backOn(8) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, activeDays: backOn(7) }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, paymentFailedAt: ago(3 * DAY) }, NOW)).toBeNull()
    })

    it('asks a plan set to cancel too, but not one that is over, past due, or paused before the moment', () => {
        expect(pickLifecycleEmail({ ...due, subscriptionCancelAt: ahead(20 * DAY) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, paymentFailedAt: ago(10 * DAY) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, trialPaymentFailed: true }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, subscriptionEntitled: false }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, pauseStartsAt: ago(2 * DAY), pauseEndsAt: ahead(30 * DAY) }, NOW)).toBeNull()
    })

    it('asks once per person, for life', () => {
        expect(pickLifecycleEmail({ ...due, sent: [sent('trustpilot_invite', { sentAt: ago(700 * DAY) })] }, NOW)).toBeNull()
    })

    it('reaches past its window in a catch-up, and nothing else with it', () => {
        const catchUp = { ladder: ['trustpilot_invite'], late: true } as const
        const old = customer({ planInterval: 'lifetime', lifetimeSince: ago(50 * DAY) })
        expect(pickLifecycleEmail(old, NOW)).toBeNull()
        expect(pickLifecycleEmail(old, NOW, catchUp)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...old, activeDays: backOn(7) }, NOW, catchUp)).toBeNull()
        expect(pickLifecycleEmail({ ...old, wantsProduct: false }, NOW, catchUp)).toBeNull()
        expect(pickLifecycleEmail({ ...old, sent: [sent('trustpilot_invite', { sentAt: ago(30 * DAY) })] }, NOW, catchUp)).toBeNull()
        expect(pickLifecycleEmail({ ...old, sent: [sent('usage_drop', { sentAt: ago(HOUR) })] }, NOW, catchUp)).toBeNull()
        expect(pickLifecycleEmail({ ...old, lifetimeSince: ago(13 * DAY) }, NOW, catchUp)).toBeNull()
    })
})
