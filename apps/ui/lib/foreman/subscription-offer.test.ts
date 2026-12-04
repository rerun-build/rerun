import { describe, expect, it } from 'vitest'

import type { RerunCredit } from '@/lib/engine/ai-sources'
import { drawsPlanCard, subscriptionRelaunchDue } from './subscription-offer'

const credit = (leftMicros: number, budgetMicros = 2_000_000, extra: Partial<RerunCredit> = {}): RerunCredit => ({ usedMicros: budgetMicros - leftMicros, budgetMicros, resetAt: null, percent: 0, ...extra })
const declined = { declined: ['first_coworker' as const] }

describe('subscriptionRelaunchDue', () => {
    it('relaunches once the credit falls under a fifth, after a "Not now"', () => {
        expect(subscriptionRelaunchDue(declined, false, credit(390_000))).toBe(true)
        expect(subscriptionRelaunchDue(declined, false, credit(400_000))).toBe(false)
    })

    it('never relaunches what was not declined, nor twice', () => {
        expect(subscriptionRelaunchDue(undefined, false, credit(100_000))).toBe(false)
        expect(subscriptionRelaunchDue({ declined: ['low_credit'] }, false, credit(100_000))).toBe(false)
        expect(subscriptionRelaunchDue({ ...declined, relaunchedAt: '2026-12-04T10:00:00Z' }, false, credit(100_000))).toBe(false)
    })

    it('stays quiet once a plan of their own is plugged in', () => {
        expect(subscriptionRelaunchDue(declined, true, credit(100_000))).toBe(false)
    })

    it('has nothing to relaunch on where no credit is metered', () => {
        expect(subscriptionRelaunchDue(declined, false, credit(0, 0))).toBe(false)
        expect(subscriptionRelaunchDue(declined, false, credit(0, 0, { none: true }))).toBe(false)
    })
})

describe('drawsPlanCard', () => {
    it('is drawn by the web and desktop app only, never on the phone nor for an API caller', () => {
        expect(drawsPlanCard('web', 'dashboard')).toBe(true)
        expect(drawsPlanCard('ios', 'dashboard')).toBe(false)
        expect(drawsPlanCard('android', 'dashboard')).toBe(false)
        expect(drawsPlanCard('web', 'api')).toBe(false)
    })
})
