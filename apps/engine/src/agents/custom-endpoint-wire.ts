import { APICallError, type LanguageModelMiddleware } from 'ai'
import { withoutReasoning } from '../runtime/replayed-reasoning.js'
import { nonStrictToolsMiddleware, responsesStoreOffMiddleware, type LanguageModelV3 } from './opencode.js'

type StreamResult = Awaited<ReturnType<LanguageModelV3['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never
type Usage = Extract<StreamPart, { type: 'finish' }>['usage']
type PromptPart = { type: string; providerOptions?: Record<string, Record<string, unknown> | undefined> }

const isUnreplayableReasoning = (part: PromptPart): boolean => part.type === 'reasoning' && !part.providerOptions?.openai?.reasoningEncryptedContent

// The SDK only asks for the encrypted reasoning on the model ids it knows to reason (`gpt-6.2-sol`,
// not an Azure deployment named freely nor `model-router`). Without it, the next step points back
// at the thought by its id alone, which a server keeping nothing (`store: false`) refuses.
const unreplayableReasoningMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => ({
        ...params,
        prompt: params.prompt.map(message => (message.role === 'assistant' && message.content.some(isUnreplayableReasoning) ? withoutReasoning(message) : message)),
    }),
}

// The SDK drops a picked effort on a model id it does not know to reason, over Responses only: the
// level reaches `reasoning.effort` once it is told the model reasons.
const responsesEffortMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => {
        const openai = params.providerOptions?.openai
        if (!openai?.reasoningEffort) return params
        return { ...params, providerOptions: { ...params.providerOptions, openai: { ...openai, forceReasoning: true } } }
    },
}

export const customResponsesMiddleware: LanguageModelMiddleware[] = [responsesStoreOffMiddleware, unreplayableReasoningMiddleware, responsesEffortMiddleware, nonStrictToolsMiddleware]

// OpenAI counts the cached tokens inside the input. Some gateways leave them out (GigaChat on Cloud.ru) or
// weigh them by their price (Abacus RouteLLM): more cache than input is the one sign of it, and the sum
// is then the input, a little high on a weighted count.
function withCacheInInput(usage: Usage): Usage {
    const { total, cacheRead, cacheWrite } = usage.inputTokens
    if (total === undefined || cacheRead === undefined || cacheRead <= total) return usage
    return { ...usage, inputTokens: { ...usage.inputTokens, total: total + cacheRead, noCache: Math.max(0, total - (cacheWrite ?? 0)) } }
}

export const cacheWithinInputMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate()
        return { ...result, usage: withCacheInInput(result.usage) }
    },
    wrapStream: async ({ doStream }) => {
        const result = await doStream()
        return {
            ...result,
            stream: result.stream.pipeThrough(
                new TransformStream<StreamPart, StreamPart>({
                    transform(part, controller) {
                        controller.enqueue(part.type === 'finish' ? { ...part, usage: withCacheInInput(part.usage) } : part)
                    },
                }),
            ),
        }
    },
}

// Azure's GPT reasoning models refuse tools over chat with a 400 "… To use function tools, use
// /v1/responses", OpenAI's Responses-only models with a 404, while other models of the same resource
// fail on `/responses`.
const POINTS_AT_RESPONSES = /\/responses\b/
const REFUSAL_STATUSES = new Set([400, 404])
const NO_SUCH_ROUTE = new Set([404, 405])

// Pairs of an endpoint's address and a model that the Responses API answered. Kept until the engine
// restarts: the first call after it pays one more refusal.
const answeredOverResponses = new Set<string>()

function asksForResponses(error: unknown): boolean {
    if (!APICallError.isInstance(error) || !REFUSAL_STATUSES.has(error.statusCode ?? 0)) return false
    return POINTS_AT_RESPONSES.test(error.message) || POINTS_AT_RESPONSES.test(error.responseBody ?? '')
}

const servesNoResponses = (error: unknown): boolean => APICallError.isInstance(error) && NO_SUCH_ROUTE.has(error.statusCode ?? 0)

// A custom endpoint is spoken to over chat, the one API every such server serves. A model that
// answers it can only be used over Responses gets the same call again there, and every later one
// once Responses has answered. A server without `/responses` leaves the user the refusal of chat.
export function chatThenResponsesModel({ baseUrl, chat, responses }: { baseUrl: string; chat: LanguageModelV3; responses: LanguageModelV3 }): LanguageModelV3 {
    const key = `${baseUrl}\n${chat.modelId}`
    async function call<Result>(run: (model: LanguageModelV3) => PromiseLike<Result>): Promise<Result> {
        if (answeredOverResponses.has(key)) return run(responses)
        try {
            return await run(chat)
        } catch (refusal) {
            if (!asksForResponses(refusal)) throw refusal
            try {
                const result = await run(responses)
                answeredOverResponses.add(key)
                return result
            } catch (error) {
                throw servesNoResponses(error) ? refusal : error
            }
        }
    }
    return {
        specificationVersion: 'v3',
        provider: chat.provider,
        modelId: chat.modelId,
        supportedUrls: chat.supportedUrls,
        doGenerate: options => call(model => model.doGenerate(options)),
        doStream: options => call(model => model.doStream(options)),
    }
}
