import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle as titleIn, classifyChatError, describeSubscriptionLimit, friendlyError as friendlyIn, type ChatErrorKind } from './chat-error'

const english = englishTranslator('chatErrors')
const friendlyError = (message: string) => friendlyIn(message, english)
const chatErrorTitle = (kind: ChatErrorKind, message: string) => titleIn(kind, message, english)

describe('Kimi Code plan limits', () => {
    const fiveHour = 'Error: Kimi Code limit reached: 5-hour window · resets Dec 18, 3:00 PM UTC'
    const monthly = 'Error: Kimi Code limit reached: monthly window · resets Jan 1, 12:00 AM UTC'
    const notInPlan = 'Error: Kimi Code plan does not include `kimi/k3.1-pro-highspeed`'
    const noPlan = 'Error: No Kimi Code plan on this Kimi account'

    it('reads a spent 5-hour window as the session of the plan, with its reset', () => {
        expect(classifyChatError(fiveHour)).toBe('usage_limit')
        expect(describeSubscriptionLimit(fiveHour)).toEqual({ plan: 'kimi', scope: 'session', resetsAt: 'Dec 18, 3:00 PM UTC' })
        expect(friendlyError(fiveHour)).toBe('Your Kimi Code plan has used up its current usage window. It refills at Dec 18, 3:00 PM UTC; switch this coworker to another model in the meantime.')
    })

    it('reads a spent month with its own words', () => {
        expect(describeSubscriptionLimit(monthly)).toEqual({ plan: 'kimi', scope: 'monthly', resetsAt: 'Jan 1, 12:00 AM UTC' })
        expect(chatErrorTitle('usage_limit', monthly)).toBe('Kimi Code monthly limit reached')
        expect(friendlyError(monthly)).toBe('Your Kimi Code plan has reached its monthly limit. It resets Jan 1, 12:00 AM UTC; switch this coworker to another model until then.')
    })

    it('names the model the tier does not serve', () => {
        expect(classifyChatError(notInPlan)).toBe('usage_limit')
        expect(describeSubscriptionLimit(notInPlan)).toEqual({ plan: 'kimi', scope: 'not_in_plan', modelName: 'Kimi K3.1 Pro HighSpeed' })
    })

    it('tells an account without Kimi Code apart from an expired sign-in', () => {
        expect(classifyChatError(noPlan)).toBe('usage_limit')
        expect(describeSubscriptionLimit(noPlan)).toEqual({ plan: 'kimi', scope: 'no_subscription' })
        expect(chatErrorTitle('usage_limit', noPlan)).toBe('No Kimi Code plan')
        expect(friendlyError(noPlan)).toContain('Subscribe to Plus or above on kimi.com')
    })

    it('names the two refusals no window explains, in words the chat translates', () => {
        const busy = 'Error: Kimi limits how many requests this account runs at once'
        const outdated = 'Error: Kimi refused this version of Kimi Code CLI'
        expect(chatErrorTitle(classifyChatError(busy), busy)).toBe('Kimi account busy')
        expect(friendlyError(busy)).toBe('This Kimi account is already answering another request. Send your message again once it is done.')
        expect(chatErrorTitle(classifyChatError(outdated), outdated)).toBe('Kimi Code needs an update')
        expect(friendlyError(outdated)).toBe('Kimi no longer serves this version of Kimi Code. Update the engine, then try again.')
    })

    it('leaves a Kimi model reached through OpenRouter to the generic rules', () => {
        expect(describeSubscriptionLimit('Error: You exceeded your current quota for moonshotai/kimi-k3.1-pro').plan).not.toBe('kimi')
    })
})
