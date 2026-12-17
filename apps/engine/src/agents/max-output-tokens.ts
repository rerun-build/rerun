import type { LanguageModelMiddleware } from 'ai'

// The SDK caps an id it does not know at 4096 output tokens, which cuts a file written through a
// tool call in the middle of its argument.
const MAX_OUTPUT_TOKENS_CEILING = 32_000

export const maxOutputTokensMiddleware = (outputLimit: number): LanguageModelMiddleware => ({
    specificationVersion: 'v3',
    transformParams: async ({ params }) => ({ ...params, maxOutputTokens: params.maxOutputTokens ?? Math.min(outputLimit, MAX_OUTPUT_TOKENS_CEILING) }),
})
