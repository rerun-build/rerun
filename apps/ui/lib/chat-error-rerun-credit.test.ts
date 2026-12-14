import { englishTranslator } from '@/lib/i18n/english-translator'
import { describe, expect, it } from 'vitest'
import { classifyChatError, friendlyError as friendlyIn, isBudgetExhausted } from './chat-error'

const english = englishTranslator('chatErrors')
const friendlyError = (message: string) => friendlyIn(message, english)

// A 402 is the Rerun credit only when it comes from the Rerun proxy: the chat would otherwise send
// someone running on their own provider to the credit notice.
describe('a 402 that is not the Rerun credit', () => {
    // A custom endpoint (xAI here) answering 402 for its own account: the notice reads the server's own
    // sentence, and a "402" inside it (a team id) is not the Rerun credit.
    it('tells a custom endpoint 402 apart from the Rerun credit', () => {
        const spentAtXai = 'AI_APICallError: Custom endpoint refused the request: Your team 4021a7 has either used all available credits or reached its monthly spending limit.'
        expect(classifyChatError(spentAtXai)).toBe('generic')
        expect(friendlyError(spentAtXai)).toBe('Custom endpoint refused the request: Your team 4021a7 has either used all available credits or reached its monthly spending limit.')
        expect(classifyChatError('AI_APICallError: Custom endpoint refused the request: Payment Required')).toBe('generic')
        expect(classifyChatError('AI_APICallError: Payment Required')).toBe('budget')
        expect(classifyChatError('rerun_budget_exhausted')).toBe('budget')
    })

    // RER-138: an OpenAI refusal quotes item ids in hex, and one of them held "402". The chat showed
    // the Rerun credit notice to someone running on their own OpenAI key.
    it('reads a 402 only as a status, never inside an id or a message index', () => {
        const refusal = "ProviderRefusedError: Provider returned error: Item 'fc_033c4a0c6a47b33a006afbf402050887d289123a4d7a05bdf3' of type 'function_call' was provided without its required 'reasoning' item: 'rs_033c4a0c6a47b33a006afbf3fd0c0c87d29fd7d570d1efe98b'."
        expect(classifyChatError(refusal)).toBe('provider_error')
        expect(classifyChatError('ProviderRefusedError: Provider returned error: messages.402.content.0: text content blocks must be non-empty')).toBe('provider_error')
        expect(classifyChatError('AI_APICallError: 402 Payment Required')).toBe('budget')
        expect(classifyChatError('Engine error: the hub answered 402.')).toBe('budget')
    })

    // RER-1137: Codex answers 402 for a ChatGPT workspace whose plan ended. A lifetime workspace was
    // shown the Rerun credit notice while its run had gone through its own ChatGPT sign-in.
    it('reads a deactivated ChatGPT workspace as a sign-in to redo, not the Rerun credit', () => {
        const deactivated = 'Error: unexpected status 402 Payment Required: Payment Required, url: https://chatgpt.com/backend-api/codex/responses, cf-ray: a69c042a493234ac-FRA, auth error: 402, auth error code: deactivated_workspace'
        expect(classifyChatError(deactivated)).toBe('unauthorized')
        expect(isBudgetExhausted(deactivated)).toBe(false)
        const withoutUrl = 'Error: unexpected status 402 Payment Required: Payment Required, auth error: 402, auth error code: deactivated_workspace'
        expect(classifyChatError(withoutUrl)).toBe('unauthorized')
        expect(isBudgetExhausted(withoutUrl)).toBe(false)
        expect(classifyChatError('Error: unexpected status 402 Payment Required: Payment Required, url: https://chatgpt.com/backend-api/codex/responses')).toBe('generic')
    })
})
