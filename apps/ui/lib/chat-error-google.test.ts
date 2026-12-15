import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle as titleIn, classifyChatError, describeSubscriptionLimit, friendlyError as friendlyIn, type ChatErrorKind } from './chat-error'

const english = englishTranslator('chatErrors')
const friendlyError = (message: string) => friendlyIn(message, english)
const chatErrorTitle = (kind: ChatErrorKind, message: string) => titleIn(kind, message, english)

// Google's 429s as the engine stores them after the SDK's retries, read on a customer's box (RER-1158).
// Every one opens on "You exceeded your current quota"; only the lines under it say which quota.
describe('Google quota refusals', () => {
    const head = 'AI_RetryError: Failed after 3 attempts. Last error: You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits. To monitor your current usage, head to: https://aistudio.google.com/rate-limit. '
    const perMinute = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: 250000, model: gemini-3.5-flash-lite, description: Generate content input tokens per minute limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 16.049627195s.`
    const perDay = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 25m50.372990791s.`
    const noFreeTier = `${head}\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_input_token_count, limit: 0, model: gemini-4-carbon, description: Generate content input tokens per minute limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-4-carbon, description: Generate content requests per day limit exceeded on Free Tier. See https://aistudio.google.com/docs/rate-limits.\nPlease retry in 20m53.732797536s.`

    it('reads the per-minute limit as a provider to retry in a moment, not a spent plan', () => {
        expect(classifyChatError(perMinute)).toBe('overloaded')
        expect(chatErrorTitle('overloaded', perMinute)).toBe('Provider overloaded')
    })

    it('keeps the per-day limit a usage limit', () => {
        expect(classifyChatError(perDay)).toBe('usage_limit')
        expect(describeSubscriptionLimit(perDay)).toEqual({ plan: null, scope: 'session' })
    })

    it('names the model Google keeps out of its free tier, with the way out', () => {
        expect(classifyChatError(noFreeTier)).toBe('usage_limit')
        expect(describeSubscriptionLimit(noFreeTier)).toEqual({ plan: 'google', scope: 'not_in_plan', modelName: 'Gemini 4 Carbon' })
        expect(chatErrorTitle('usage_limit', noFreeTier)).toBe("Gemini 4 Carbon isn't in Google's free tier")
        expect(friendlyError(noFreeTier)).toBe("Google's free tier doesn't include Gemini 4 Carbon. Turn on billing for your AI Studio key, or pick another model.")
    })

    it('does not send a key already billed to turn billing on', () => {
        const noPaidQuota = noFreeTier.replaceAll('_free_tier_', '_paid_tier_')
        expect(classifyChatError(noPaidQuota)).toBe('usage_limit')
        expect(describeSubscriptionLimit(noPaidQuota)).toEqual({ plan: null, scope: 'not_in_plan', modelName: 'Gemini 4 Carbon' })
        expect(chatErrorTitle('usage_limit', noPaidQuota)).toBe('Gemini 4 Carbon unavailable')
        expect(friendlyError(noPaidQuota)).toBe("This connection can't run Gemini 4 Carbon. Pick another model to keep going.")
    })
})
