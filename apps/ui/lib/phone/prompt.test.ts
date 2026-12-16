import { describe, expect, it } from 'vitest'
import { shouldAskForPhone, type PhonePromptState } from './prompt'

const TRIAL_AFTER_FIRST_COWORKER: PhonePromptState = {
    blocked: false,
    whiteLabel: false,
    trialOwner: true,
    firstCoworker: true,
    subscriptionStatus: 'trialing',
    onboarded: true,
    phoneStatus: 'none',
    dismissed: false,
}

describe('shouldAskForPhone', () => {
    it('asks a trial owner once their first coworker exists, a number typed without a code included', () => {
        expect(shouldAskForPhone(TRIAL_AFTER_FIRST_COWORKER)).toBe(true)
        expect(shouldAskForPhone({ ...TRIAL_AFTER_FIRST_COWORKER, phoneStatus: 'unverifiable' })).toBe(true)
        expect(shouldAskForPhone({ ...TRIAL_AFTER_FIRST_COWORKER, phoneStatus: 'skipped' })).toBe(true)
    })

    it.each([
        ['to a member invited into the trial', { trialOwner: false }],
        ['before the first coworker', { firstCoworker: false }],
        ['a verified number', { phoneStatus: 'verified' }],
        ['a number not read yet', { phoneStatus: null }],
        ['after "Later"', { dismissed: true }],
        ['a paid workspace', { subscriptionStatus: 'active' }],
        ['during the onboarding', { onboarded: false }],
        ['over another journey', { blocked: true }],
        ["on an organization's address", { whiteLabel: true }],
    ] as const)('stays quiet %s', (_label, change) => {
        expect(shouldAskForPhone({ ...TRIAL_AFTER_FIRST_COWORKER, ...change })).toBe(false)
    })
})
