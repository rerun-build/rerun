import { createAnthropic } from '@ai-sdk/anthropic'
import { formatResetTime } from '../lib/reset-time.js'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModelMiddleware, wrapLanguageModel } from 'ai'
import { CONNECTION_TOKEN_KEY, antigravitySeesImages, azureSeesImages, grokSeesImages, OPENCODE_CREDITS_USED_UP, OPENCODE_GO_LIMIT, OPENCODE_SESSION_HEADER, isFreeOpencodeModel, type OpencodeModel, type OpencodeWire, type PlanLimitWindow, type Provider } from '@rerun/contracts'
import { forceOpencodeCatalogRefresh, opencodeModel } from '../connections/opencode-catalog.js'
import { opencodePlanLimits } from '../connections/opencode-plan-limits.js'
import { spentPlanWindow } from '../connections/plan-limits.js'
import type { LoadedConnection } from '../connections/types.js'
import { opencodeUserAgent } from '../runtime/build-info.js'
import { refusalMessageOf, refusalResponse } from '../lib/refusal-body.js'
import { azureBehaviour } from './azure.js'
import { chatReasoningReplayFetch, chatReasoningReplayMiddleware, MISSING_REASONING } from './chat-reasoning-replay.js'
import { googleToolSchemaMiddleware } from './google-tool-schema.js'
import { maxOutputTokensMiddleware } from './max-output-tokens.js'
import { openrouterStreamRetryMiddleware } from './openrouter-stream-retry.js'
import { opencodeChatReasoningMiddleware } from './opencode-stream.js'

type FetchFunction = typeof globalThis.fetch

// What an OpenCode model behaves like everywhere a provider is switched on (caching, reasoning,
// screenshots): the provider whose wire format it is served on. `openrouter` stands for the OpenAI
// chat format, which is what OpenRouter speaks.
export type OpencodeBehaviour = 'anthropic' | 'openai' | 'openrouter' | 'google'

const BEHAVIOUR_OF_WIRE: Record<OpencodeWire, OpencodeBehaviour> = { anthropic: 'anthropic', responses: 'openai', chat: 'openrouter', google: 'google' }

export function opencodeBehaviour(model: string): OpencodeBehaviour | undefined {
    const entry = opencodeModel(model)
    return entry && BEHAVIOUR_OF_WIRE[entry.wire]
}

// The behaviours that speak the OpenAI chat format: a tool message is text only, and the model is
// sent its reasoning back only when `sendsReasoningBack` says so.
export const CHAT_FORMAT_PROVIDERS: ReadonlySet<Provider> = new Set(['rerun', 'openrouter', 'custom'])

// OpenCode's chat models get their reasoning back in `reasoning_content`, as OpenCode's own client
// sends it: some refuse an earlier turn without it (RER-769).
export function sendsReasoningBack(provider: Provider, model: string): boolean {
    return provider === 'opencode' && opencodeModel(model)?.wire === 'chat'
}

// The provider a model behaves like: itself, for OpenCode the one its wire format belongs to, for
// Grok OpenAI's, whose Responses API its subscription's proxy speaks, and for an Azure deployment the
// one whose format it is spoken to in, read off the connection that holds it.
export function behaviourOf(provider: Provider, model: string, connection?: LoadedConnection | null): Provider {
    if (provider === 'grok') return 'openai'
    if (provider === 'azure') return azureBehaviour(connection?.config.azure, model)
    if (provider !== 'opencode') return provider
    return opencodeBehaviour(model) ?? 'openrouter'
}

// An image sent to a model that cannot see is dropped by OpenCode without a word: the engine has
// to know before it sends one. A custom endpoint says nothing about it, so its owner does, and the
// default is no: a text-only local model answers an image with an error. Every other provider is
// trusted with the images it is handed.
export function modelSeesImages(provider: Provider, model: string, connection?: LoadedConnection | null): boolean {
    if (provider === 'custom') return connection?.config.vision === true
    if (provider === 'grok') return grokSeesImages(model)
    if (provider === 'antigravity') return antigravitySeesImages(model)
    if (provider === 'azure') return azureSeesImages(connection?.config.azure, model)
    if (provider !== 'opencode') return true
    return opencodeModel(model)?.images ?? true
}

// The model a `vision_analyze` call goes to when the run's own model cannot see: the cheapest Go
// model switched on for this connection that can, since Go is already paid for. Never a free one:
// its endpoint can train on what it is sent, so it only runs when a member picks it on purpose.
export function opencodeVisionModel(connection: LoadedConnection | null): string | null {
    const seeing = (connection?.config.models ?? [])
        .map(opencodeModel)
        .filter((model): model is OpencodeModel => !!model && model.images && !isFreeOpencodeModel(model.price))
        .sort((a, b) => Number(b.plan === 'go') - Number(a.plan === 'go') || a.price.input + a.price.output - (b.price.input + b.price.output))
    return seeing[0]?.id ?? null
}



const WINDOW_NAME: Record<PlanLimitWindow['kind'], string> = { session: '5-hour', weekly: 'weekly', monthly: 'monthly', model: 'model' }

function goLimitMessage(window: PlanLimitWindow): string {
    const reset = window.resetsAt ? ` · resets ${formatResetTime(new Date(window.resetsAt))}` : ''
    return `${OPENCODE_GO_LIMIT}: ${WINDOW_NAME[window.kind]} window${reset}`
}

type RefusalContext = { connection: LoadedConnection | null; model: OpencodeModel }

// OpenCode's refusals name neither the plan nor the window, and the chat classifies what it reads.
// They are rewritten into the sentences `describeSubscriptionLimit` knows.
async function rewrittenRefusal(status: number, original: string, { connection, model }: RefusalContext): Promise<string | null> {
    if (status === 401) return `OpenCode key refused (401): ${original}`
    if (status === 402) return `${OPENCODE_CREDITS_USED_UP}: ${original}`
    if (status === 400 && /model is unavailable/i.test(original)) {
        forceOpencodeCatalogRefresh()
        return `Provider returned error: OpenCode no longer offers ${model.label} (${original})`
    }
    // A 429 is a plain rate limit until the account's usage, read again now, says a window is spent.
    if (status === 429 && model.plan === 'go' && connection) {
        await opencodePlanLimits.refresh(connection)
        const spent = spentPlanWindow(connection.id)
        return spent ? goLimitMessage(spent) : null
    }
    return null
}

async function withRewrittenRefusal(response: Response, context: RefusalContext): Promise<Response> {
    if (response.ok) return response
    const text = await response.text()
    const message = await rewrittenRefusal(response.status, refusalMessageOf(text), context)
    return refusalResponse(response, text, message, 'opencode')
}

/**
 * Every request to OpenCode carries the conversation it belongs to (refused without it) and the
 * engine's name. A redirect is refused rather than followed: `x-api-key` and `x-goog-api-key` would
 * ride along to wherever it points.
 */
export function opencodeFetch({ sessionId, ...context }: RefusalContext & { sessionId: string }, inner: FetchFunction = fetch): FetchFunction {
    return async (input, init) => {
        const headers = new Headers(init?.headers)
        headers.set(OPENCODE_SESSION_HEADER, sessionId)
        headers.set('User-Agent', opencodeUserAgent())
        return withRewrittenRefusal(await inner(input, { ...init, headers, redirect: 'error' }), context)
    }
}

// Without it the SDK points back at earlier items by reference (`item_reference`), which only
// OpenAI's own store can resolve.
export const responsesStoreOffMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => ({ ...params, providerOptions: { ...params.providerOptions, openai: { ...params.providerOptions?.openai, store: false } } }),
}

// A tool sent without `strict` is turned strict by OpenAI's Responses API whenever its schema allows:
// every property becomes required, so the model fills each optional filter of an MCP tool (RER-1611).
export const nonStrictToolsMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => ({
        ...params,
        tools: params.tools?.map(tool => (tool.type === 'function' && tool.strict === undefined ? { ...tool, strict: false } : tool)),
    }),
}

export type LanguageModelV3 = Parameters<typeof wrapLanguageModel>[0]['model']

export type OpencodeLanguageModel = { model: LanguageModelV3; entry: OpencodeModel; middleware: LanguageModelMiddleware[] }

export class OpencodeModelError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'OpencodeModelError'
    }
}

/**
 * The model behind a `go/…` or `console/…` id, on the SDK of the format OpenCode serves it on. Only
 * the id without its plan leaves the box: Google puts it in the URL path. No `name` is passed to
 * the SDKs, so each keeps reading its own `providerOptions` key (`anthropic`, `openai`, `google`).
 */
export function opencodeLanguageModel(connection: LoadedConnection | null, modelId: string, sessionId: string): OpencodeLanguageModel {
    const apiKey = connection?.env[CONNECTION_TOKEN_KEY.opencode]
    if (!apiKey) throw new OpencodeModelError('This OpenCode connection has no key. Add it again in AI providers.')
    const entry = opencodeModel(modelId)
    if (!entry) throw new OpencodeModelError(`OpenCode does not offer ${modelId}. Pick another model.`)
    const options = { apiKey, baseURL: entry.baseUrl, fetch: opencodeFetch({ sessionId, connection, model: entry }) }
    switch (entry.wire) {
        case 'anthropic':
            return { model: createAnthropic(options)(entry.upstreamId), entry, middleware: [maxOutputTokensMiddleware(entry.outputLimit)] }
        case 'responses':
            return { model: createOpenAI(options).responses(entry.upstreamId), entry, middleware: [responsesStoreOffMiddleware, nonStrictToolsMiddleware] }
        case 'chat':
            return { model: createOpenAI({ ...options, fetch: chatReasoningReplayFetch(options.fetch, entry.reasoning ? MISSING_REASONING : undefined) }).chat(entry.upstreamId), entry, middleware: [chatReasoningReplayMiddleware, openrouterStreamRetryMiddleware, opencodeChatReasoningMiddleware] }
        case 'google':
            return { model: createGoogleGenerativeAI(options)(entry.upstreamId), entry, middleware: [googleToolSchemaMiddleware] }
    }
}
