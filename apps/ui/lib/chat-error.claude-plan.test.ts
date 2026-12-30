import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle, classifyChatError, describeSubscriptionLimit, friendlyError } from './chat-error'

const english = englishTranslator('chatErrors')

// RER-2009: Claude Code's own words, on a sign-in that still works.
const REFUSALS = [
    "AI_LoadAPIKeyError: Claude Code can't use your Claude subscription, usually because your plan has ended or a payment is past due · Pay or renew at https://claude.ai/settings/billing (if you just paid, try again shortly)",
    "AI_LoadAPIKeyError: Claude Code isn't included in your plan · Upgrade to Pro to keep going: https://claude.ai/upgrade (if you just paid, try again shortly)",
]

describe('a Claude account with no active plan', () => {
    it.each(REFUSALS)('says the plan is missing instead of the raw words: %s', message => {
        expect(classifyChatError(message)).toBe('usage_limit')
        expect(describeSubscriptionLimit(message)).toEqual({ plan: 'claude', scope: 'no_subscription' })
        expect(chatErrorTitle('usage_limit', message, english)).toBe('No active Claude plan')
        expect(friendlyError(message, english)).toContain('Renew it on claude.ai')
    })

    it('keeps a dead sign-in as a sign-in to renew', () => {
        for (const message of ['Failed to authenticate: OAuth token revoked. Please log in again or contact your administrator.', 'Authentication failed. Ensure Claude CLI is logged in.']) {
            expect(classifyChatError(message)).toBe('unauthorized')
        }
    })
})
