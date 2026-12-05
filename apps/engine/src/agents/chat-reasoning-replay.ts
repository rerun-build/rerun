import { AsyncLocalStorage } from 'node:async_hooks'
import type { LanguageModelMiddleware } from 'ai'

type FetchFunction = typeof globalThis.fetch
type CallParams = Parameters<NonNullable<LanguageModelMiddleware['wrapStream']>>[0]['params']

// The reasoning of each assistant message of the call, in the order the messages come.
const replayedReasoning = new AsyncLocalStorage<string[]>()

function assistantReasoning(prompt: CallParams['prompt']): string[] {
    return prompt
        .filter(message => message.role === 'assistant')
        .map(message => message.content.flatMap(part => (part.type === 'reasoning' ? [part.text] : [])).join(''))
}

/**
 * Some models served on the OpenAI chat format refuse an assistant message that comes back without
 * the reasoning it was written with (Reflection Beam: "Missing required parameter:
 * 'messages[2].reasoning_content'", RER-769). `@ai-sdk/openai` drops the reasoning parts while it
 * writes the request, so they are read here and put back by `chatReasoningReplayFetch`.
 */
export const chatReasoningReplayMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    wrapGenerate: async ({ doGenerate, params }) => replayedReasoning.run(assistantReasoning(params.prompt), doGenerate),
    wrapStream: async ({ doStream, params }) => replayedReasoning.run(assistantReasoning(params.prompt), doStream),
}

// Reflection Beam refuses a turn without reasoning even when the field is there but empty, and the
// engine writes such turns itself (a stopped turn's note, the memory note, a session begun on another
// model): they get this instead.
export const MISSING_REASONING = 'No reasoning was kept for this turn.'

// The SDK writes one chat message per assistant message, in order: the k-th assistant message of the
// body is the k-th of the prompt.
export function chatReasoningReplayFetch(inner: FetchFunction, standIn?: string): FetchFunction {
    return async (input, init) => {
        const reasoning = replayedReasoning.getStore() ?? []
        if (!(standIn || reasoning.some(Boolean)) || typeof init?.body !== 'string') return inner(input, init)
        let body: { messages?: unknown }
        try {
            body = JSON.parse(init.body) as { messages?: unknown }
        } catch {
            return inner(input, init)
        }
        if (!Array.isArray(body.messages)) return inner(input, init)
        let assistantIndex = 0
        const messages = (body.messages as { role?: string }[]).map(message => {
            if (message.role !== 'assistant') return message
            const text = reasoning[assistantIndex++] || standIn
            return text ? { ...message, reasoning_content: text } : message
        })
        return inner(input, { ...init, body: JSON.stringify({ ...body, messages }) })
    }
}
