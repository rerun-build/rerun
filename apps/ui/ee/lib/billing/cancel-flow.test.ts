import { describe, expect, it } from 'vitest'
import { RETENTION_CLAIMED_METADATA_KEY, addOneMonth, cancelReasonTextSchema, cancelFlowPhase, paidLeftCents, pauseOfferEvent, pauseWindow, reminderDate, retentionOfferFor, retentionOfferOfCoupon, trialAnswerFor } from './cancel-flow'

const DAY = 24 * 60 * 60_000
const NOW = new Date('2026-10-02T12:00:00Z')
const ahead = (ms: number) => new Date(NOW.getTime() + ms)

describe('cancelFlowPhase', () => {
    it('opens the paid flow on an active subscription and the trial flow on a trial with a card', () => {
        expect(cancelFlowPhase('active', true)).toBe('paid')
        expect(cancelFlowPhase('trialing', true)).toBe('trial')
    })

    it('has no flow for a trial without a card, which ends on its own, nor for a late payment', () => {
        expect(cancelFlowPhase('trialing', false)).toBeNull()
        expect(cancelFlowPhase('past_due', true)).toBeNull()
        expect(cancelFlowPhase('canceled', true)).toBeNull()
        expect(cancelFlowPhase(null, false)).toBeNull()
    })
})

describe('reminderDate', () => {
    it('reminds a paying customer a week before the renewal', () => {
        expect(reminderDate('paid', ahead(27 * DAY), NOW)).toEqual(ahead(20 * DAY))
    })

    it('reminds a trial the day before its first charge', () => {
        expect(reminderDate('trial', ahead(2 * DAY), NOW)).toEqual(ahead(DAY))
    })

    it('offers no reminder once its moment has passed', () => {
        expect(reminderDate('paid', ahead(5 * DAY), NOW)).toBeNull()
        expect(reminderDate('trial', ahead(20 * 60 * 60_000), NOW)).toBeNull()
    })
})

describe('paidLeftCents', () => {
    it('is the share of the period still ahead', () => {
        expect(paidLeftCents(4900, ahead(-3 * DAY), ahead(27 * DAY), NOW)).toBe(4410)
    })

    it('stays within the bill on dates outside the period', () => {
        expect(paidLeftCents(4900, ahead(DAY), ahead(30 * DAY), NOW)).toBe(4900)
        expect(paidLeftCents(4900, ahead(-30 * DAY), ahead(-DAY), NOW)).toBe(0)
        expect(paidLeftCents(4900, NOW, NOW, NOW)).toBe(0)
    })
})

describe('retentionOfferFor', () => {
    const clean = { metadata: {} }

    it('offers a pause to a paying customer and more days to a trial', () => {
        expect(retentionOfferFor('paid', clean)).toBe('pause')
        expect(retentionOfferFor('trial', clean)).toBe('trial_days')
    })

    it('never offers twice to the same workspace, whatever the first offer was', () => {
        const claimed = { metadata: { [RETENTION_CLAIMED_METADATA_KEY]: '2026-09-01T00:00:00Z' } }
        expect(retentionOfferFor('paid', claimed)).toBeNull()
        expect(retentionOfferFor('trial', claimed)).toBeNull()
    })
})

describe('pauseWindow', () => {
    it('starts at the end of the period paid and ends one or two months later', () => {
        const periodEnd = new Date('2026-10-29T08:00:00Z')
        expect(pauseWindow(periodEnd, 1)).toEqual({ startsAt: periodEnd, endsAt: new Date('2026-11-29T08:00:00Z') })
        expect(pauseWindow(periodEnd, 2).endsAt).toEqual(new Date('2026-12-29T08:00:00Z'))
    })

    it('ends on a renewal as Stripe dates it: the day of the anchor, held to the last day of a shorter month', () => {
        expect(pauseWindow(new Date('2027-01-31T08:00:00Z'), 1).endsAt).toEqual(new Date('2027-02-28T08:00:00Z'))
        // Anchored on the 31st, a period that ended on February 28 comes back on March 31.
        expect(pauseWindow(new Date('2027-02-28T08:00:00Z'), 1, 31).endsAt).toEqual(new Date('2027-03-31T08:00:00Z'))
    })

    it('names each pause in the retention events', () => {
        expect(pauseOfferEvent(1)).toBe('pause_1m')
        expect(pauseOfferEvent(2)).toBe('pause_2m')
    })
})

describe('trialAnswerFor', () => {
    it('answers a trial that ran out of time with more days, and the price with its own AI', () => {
        for (const reason of ['unused', 'too_complex', 'other'] as const) expect(trialAnswerFor(reason, true)).toBe('days')
        expect(trialAnswerFor('too_expensive', true)).toBe('own_ai')
        expect(trialAnswerFor('too_expensive', false)).toBe('own_ai')
    })

    it('offers nothing time cannot fix, nor days that no longer fit', () => {
        for (const reason of ['low_quality', 'missing_features', 'switched_service'] as const) expect(trialAnswerFor(reason, true)).toBeNull()
        expect(trialAnswerFor('unused', false)).toBeNull()
    })
})

describe('retentionOfferOfCoupon', () => {
    it('still recognises the coupons of the former offers, and only them', () => {
        expect(retentionOfferOfCoupon('rerun_retention_base_1usd')).toBe('base_1usd')
        expect(retentionOfferOfCoupon('rerun_retention_base_1usd_29')).toBe('base_1usd')
        expect(retentionOfferOfCoupon('rerun_retention_base_1usd_39')).toBe('base_1usd')
        expect(retentionOfferOfCoupon('rerun_retention_base_1usdx')).toBeNull()
        expect(retentionOfferOfCoupon('rerun_retention_trial_half')).toBe('trial_half')
        expect(retentionOfferOfCoupon('LAUNCH20')).toBeNull()
        expect(retentionOfferOfCoupon(null)).toBeNull()
    })
})

describe('addOneMonth', () => {
    it('moves to the same day of the next month', () => {
        expect(addOneMonth(new Date('2026-10-29T08:00:00Z')).toISOString()).toBe('2026-11-29T08:00:00.000Z')
    })
})

describe('cancelReasonTextSchema', () => {
    const messageOf = (text: string) => cancelReasonTextSchema.safeParse(text).error?.issues[0]?.message

    it('asks for a reason in plain words when the answer is empty or blank', () => {
        expect(messageOf('')).toBe('cancelReasonRequired')
        expect(messageOf('   ')).toBe('cancelReasonRequired')
    })

    it('says how long an answer may be', () => {
        expect(messageOf('a'.repeat(1001))).toBe('cancelReasonTooLong')
    })

    it('takes a written reason', () => {
        expect(cancelReasonTextSchema.safeParse('Too expensive for us').success).toBe(true)
    })
})
