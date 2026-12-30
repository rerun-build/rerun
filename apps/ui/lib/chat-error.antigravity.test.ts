import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle as titleIn, classifyChatError, describeSubscriptionLimit, friendlyError as friendlyIn, type ChatErrorKind } from './chat-error'

const english = englishTranslator('chatErrors')
const friendlyError = (message: string) => friendlyIn(message, english)
const chatErrorTitle = (kind: ChatErrorKind, message: string) => titleIn(kind, message, english)

describe('Google AI plan limits', () => {
    const weekly = 'Error: Google AI plan limit reached: weekly window, Gemini models · resets Dec 23, 10:09 AM UTC'
    const fiveHour = 'Error: Google AI plan limit reached: 5-hour window, Claude and GPT models · resets Dec 16, 3:09 PM UTC'
    const notInPlan = 'Error: Google AI plan does not include `agy/gemini-4-neon`'
    const verify = 'Error: Google needs to verify this account · https://accounts.google.com/signin/continue?sarp=1&scc=1'
    const verifyBare = 'Error: Google needs to verify this account'

    it('reads a spent week of the plan as a usage limit, with its reset', () => {
        expect(classifyChatError(weekly)).toBe('usage_limit')
        expect(describeSubscriptionLimit(weekly)).toEqual({ plan: 'antigravity', scope: 'weekly', resetsAt: 'Dec 23, 10:09 AM UTC' })
        expect(chatErrorTitle('usage_limit', weekly)).toBe('Google AI weekly limit reached')
        expect(friendlyError(weekly)).toBe('Your Google AI plan has reached its weekly limit. It resets Dec 23, 10:09 AM UTC; switch this coworker to another model until then.')
    })

    it('reads a spent 5-hour window as the session of the plan', () => {
        expect(describeSubscriptionLimit(fiveHour)).toEqual({ plan: 'antigravity', scope: 'session', resetsAt: 'Dec 16, 3:09 PM UTC' })
        expect(friendlyError(fiveHour)).toBe('Your Google AI plan has used up its current usage window. It refills at Dec 16, 3:09 PM UTC; switch this coworker to another model in the meantime.')
    })

    it('names the model the account tier does not serve', () => {
        expect(classifyChatError(notInPlan)).toBe('usage_limit')
        expect(describeSubscriptionLimit(notInPlan)).toEqual({ plan: 'antigravity', scope: 'not_in_plan', modelName: 'Gemini 4 Neon' })
        expect(friendlyError(notInPlan)).toBe("Your Google AI plan doesn't include Gemini 4 Neon. Pick another model to keep going.")
    })

    it('hands over the link of an account Google wants verified', () => {
        expect(classifyChatError(verify)).toBe('usage_limit')
        expect(describeSubscriptionLimit(verify)).toEqual({ plan: 'antigravity', scope: 'verify', verifyUrl: 'https://accounts.google.com/signin/continue?sarp=1&scc=1' })
        expect(chatErrorTitle('usage_limit', verify)).toBe('Google needs to verify this account')
        expect(friendlyError(verify)).toContain('Open https://accounts.google.com/signin/continue?sarp=1&scc=1,')
        expect(friendlyError(verifyBare)).toBe('Google holds this account back until it\'s verified. Open Antigravity with this account and send it a message, like "hi": Google then starts its check. Finish it, then send your message again here. If no check starts, confirm your age at myaccount.google.com/age-verification and wait a few minutes with no VPN or proxy.')
    })

    it('says Google suspended the Antigravity access, not the Google account', () => {
        const suspended = "Error: Google suspended this account's Antigravity access"
        expect(classifyChatError(suspended)).toBe('usage_limit')
        expect(describeSubscriptionLimit(suspended)).toEqual({ plan: 'antigravity', scope: 'suspended' })
        expect(chatErrorTitle('usage_limit', suspended)).toBe('Google suspended your Antigravity access')
        expect(friendlyError(suspended)).toBe('Google turned it off over its terms. Your Google account still works. Appeal to Google, or pick another model to keep going.')
    })

    it('leaves a Gemini model reached with a key to the generic rules', () => {
        expect(describeSubscriptionLimit('Error: You exceeded your current quota for gemini-4-neon').plan).not.toBe('antigravity')
    })
})
