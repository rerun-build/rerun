import { describe, expect, it } from 'vitest'
import { pickLifecycleEmail } from './decide'
import { ago, ahead, DAY, HOUR, NOW, snapshot } from './decide.fixtures'

describe('pickLifecycleEmail for a plan the store bills', () => {
    it('leaves the countdown of its trial to the store, which reminds before its own charge', () => {
        const trialing = snapshot({ trialEndsAt: ahead(20 * HOUR) })
        expect(pickLifecycleEmail(trialing, NOW)?.sequenceKey).toBe('trial_ending_3d')
        expect(pickLifecycleEmail({ ...trialing, storeBilled: true }, NOW)).toBeNull()
    })

    it('leaves the countdown of a cancellation to the store, where it is resumed', () => {
        const ending = snapshot({ subscriptionPaid: true, trialEndsAt: ago(90 * DAY), subscriptionCancelAt: ahead(12 * HOUR) })
        expect(pickLifecycleEmail(ending, NOW)?.sequenceKey).toBe('subscription_ending_24h')
        expect(pickLifecycleEmail({ ...ending, storeBilled: true }, NOW)).toBeNull()
    })

    it('still says the trial ended, which the teardown counts its grace from', () => {
        const lapsed = snapshot({ trialEndsAt: ago(HOUR), subscriptionEntitled: false, trialLapsed: true, storeBilled: true })
        expect(pickLifecycleEmail(lapsed, NOW)?.sequenceKey).toBe('trial_ended')
    })
})
