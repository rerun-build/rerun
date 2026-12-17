import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { chatErrorTitle as titleIn, classifyChatError, describeSubscriptionLimit, type ChatErrorKind } from './chat-error'

const chatErrorTitle = (kind: ChatErrorKind, message: string) => titleIn(kind, message, englishTranslator('chatErrors'))

describe('Azure refusals', () => {
    const keyRefused = 'AI_APICallError: Azure refused the key of this resource: Access denied due to invalid subscription key or wrong API endpoint.'
    const deploymentGone = 'AI_APICallError: Azure resource has no deployment `gpt-6.2-sol`'
    const filtered = "AI_APICallError: The response was filtered due to the prompt triggering Azure OpenAI's content management policy."

    it('reads a refused key as a connection to sign in again', () => {
        expect(classifyChatError(keyRefused)).toBe('unauthorized')
    })

    it('names the deployment that is gone, without calling it a plan', () => {
        expect(classifyChatError(deploymentGone)).toBe('usage_limit')
        expect(describeSubscriptionLimit(deploymentGone)).toEqual({ plan: null, scope: 'not_in_plan', modelName: 'GPT-6.2 Sol' })
        expect(chatErrorTitle('usage_limit', deploymentGone)).not.toContain('plan')
    })

    it('reads the content filter as a refusal another try meets again', () => {
        expect(classifyChatError(filtered)).toBe('provider_error')
        expect(classifyChatError('AI_APICallError: Data retention required')).toBe('provider_error')
    })
})
