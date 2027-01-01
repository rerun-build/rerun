import { describe, expect, it } from 'vitest'
import { pickLifecycleEmail, type LifecycleSnapshot } from './decide'
import { ago, DAY, HOUR, NOW, sent, snapshot } from './decide.fixtures'

describe('the emails of an organization left at the payment', () => {
    // An account born on the form of the white label: its own workspace never went through onboarding.
    const left = (startedAt: Date, overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ organizationCheckout: { startedAt, name: 'Studio Nova', workspaces: 10, organizationId: null, clientName: null, planStarted: false }, onboardingCompletedAt: null, signedUpAt: ago(30 * HOUR), trialEndsAt: null, subscriptionEntitled: false, agentCount: 0, ...overrides })

    it('reminds an hour after the payment was left, then again a day after', () => {
        expect(pickLifecycleEmail(left(ago(30 * 60_000), { signedUpAt: ago(HOUR) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(left(ago(2 * HOUR), { signedUpAt: ago(2 * HOUR) }), NOW)?.sequenceKey).toBe('organization_checkout_1h')
        const reminded = [sent('organization_checkout_1h', { sentAt: ago(24 * HOUR) })]
        expect(pickLifecycleEmail(left(ago(25 * HOUR + 30 * 60_000), { sent: reminded }), NOW)?.sequenceKey).toBe('organization_checkout_24h')
    })

    it('goes ahead of the onboarding reminder due the same day', () => {
        expect(pickLifecycleEmail(left(ago(26 * HOUR)), NOW)?.sequenceKey).toBe('organization_checkout_24h')
        expect(pickLifecycleEmail(left(ago(26 * HOUR), { organizationCheckout: null }), NOW)?.sequenceKey).toBe('onboarding_resume')
    })

    it('sends each once per person, and nothing two days after', () => {
        const both = [sent('organization_checkout_1h', { sentAt: ago(3 * DAY) }), sent('organization_checkout_24h', { sentAt: ago(2 * DAY) })]
        expect(pickLifecycleEmail(left(ago(26 * HOUR), { signedUpAt: ago(10 * DAY), sent: both }), NOW)?.sequenceKey ?? '').not.toMatch(/^organization_checkout/)
        expect(pickLifecycleEmail(left(ago(49 * HOUR), { signedUpAt: ago(10 * DAY) }), NOW)).toBeNull()
    })

    it('stops once the organization is open, its trial started or paid', () => {
        expect(pickLifecycleEmail(left(ago(2 * HOUR), { signedUpAt: ago(2 * HOUR), inOrganization: true }), NOW)).toBeNull()
    })

    it('goes on for an organization already open whose trial did not start, and stops once it did', () => {
        const waiting = (planStarted: boolean) => left(ago(2 * HOUR), { signedUpAt: ago(2 * HOUR), inOrganization: true, organizationCheckout: { startedAt: ago(2 * HOUR), name: 'Studio Nova', workspaces: 10, organizationId: 'org-1', clientName: 'Globex', planStarted } })
        expect(pickLifecycleEmail(waiting(false), NOW)?.sequenceKey).toBe('organization_checkout_1h')
        expect(pickLifecycleEmail(waiting(true), NOW)).toBeNull()
    })

    it('reaches the person who opened it, founder of their workspace or not', () => {
        expect(pickLifecycleEmail(left(ago(2 * HOUR), { signedUpAt: ago(2 * HOUR), isFounder: false }), NOW)?.sequenceKey).toBe('organization_checkout_1h')
    })

    it('waits on the daily cap like every nudge', () => {
        expect(pickLifecycleEmail(left(ago(2 * HOUR), { signedUpAt: ago(2 * HOUR), sent: [sent('trustpilot_invite', { sentAt: ago(3 * HOUR) })] }), NOW)).toBeNull()
    })
})
