import type { LanguageModelMiddleware } from 'ai'
import { parseJsonOr } from '../lib/json.js'
import { logger } from '../lib/logger.js'

type FetchFunction = typeof globalThis.fetch
type WrapStream = NonNullable<LanguageModelMiddleware['wrapStream']>
type StreamResult = Awaited<ReturnType<Parameters<WrapStream>[0]['doStream']>>
type StreamPart = StreamResult['stream'] extends ReadableStream<infer Part> ? Part : never
type GenerateResult = Awaited<ReturnType<Parameters<NonNullable<LanguageModelMiddleware['wrapGenerate']>>[0]['doGenerate']>>
type ContentPart = GenerateResult['content'][number]
type ToolResultValue = Extract<StreamPart, { type: 'tool-result' }>['result']
type TextMetadata = Extract<StreamPart, { type: 'text-start' }>['providerMetadata']
type Prompt = Parameters<NonNullable<LanguageModelMiddleware['transformParams']>>[0]['params']['prompt']
type PromptPart = Exclude<Prompt[number]['content'], string>[number]

const X_SEARCH_TOOL = 'x_search'
const WEB_SEARCH_TOOL = 'web_search'

// What tells xAI's own searches from a function the model called (`call-…`): an X search's call id,
// and a web search's item id.
const X_SEARCH_CALL_ID = 'xs_'
const WEB_SEARCH_CALL_ID = 'ws_'

// The searches a Grok subscription runs on xAI's side, the way Grok Build asks for them: the plan pays
// for them where Rerun's web_search would bill its search provider. Measured on a GrokPro account on
// 2026-12-28, on grok-4.5, 4.6, 4.7 and 4.7-build-fast alike. xAI hands them out account by account:
// a refusal that names them sends the request again with fewer, down to none.
const SEARCH_LEVELS = [[{ type: X_SEARCH_TOOL }, { type: WEB_SEARCH_TOOL }], [{ type: WEB_SEARCH_TOOL }], []] as const
const NO_SEARCH_LEVEL = SEARCH_LEVELS.length - 1

// The level an account was brought down to is kept for a while, rather than refused on every step.
const SEARCH_REFUSAL = /x_search|web_search|\b(?:x|web) search\b|server[- ]side tool/i
const REFUSAL_MEMORY_MS = 6 * 60 * 60 * 1000
const refusedSearches = new Map<string, { level: number; until: number }>()

export function resetGrokSearchRefusalsForTests(): void {
    refusedSearches.clear()
}

function searchLevelOf(connectionId: string): number {
    const refused = refusedSearches.get(connectionId)
    return refused && refused.until > Date.now() ? refused.level : 0
}

/** True when xAI gives the account no search at all: Rerun's web_search is offered in its place. */
export function grokWebSearchRefused(connectionId: string): boolean {
    return searchLevelOf(connectionId) === NO_SEARCH_LEVEL
}

function isResponsesRequest(input: Parameters<FetchFunction>[0], init: RequestInit | undefined): boolean {
    const url = input instanceof Request ? input.url : String(input)
    return init?.method === 'POST' && typeof init.body === 'string' && new URL(url).pathname.endsWith('/responses')
}

function withSearchTools(body: string, searchTools: readonly { type: string }[]): string | null {
    const request = parseJsonOr(body, null) as Record<string, unknown> | null
    if (!request || typeof request !== 'object') return null
    const tools = Array.isArray(request.tools) ? request.tools : []
    return JSON.stringify({ ...request, tools: [...tools, ...searchTools] })
}

async function refusesSearch(response: Response): Promise<boolean> {
    if (response.status < 400 || response.status >= 500) return false
    return SEARCH_REFUSAL.test(await response.clone().text())
}

/** A run's requests carry the subscription's own X and web search, as far as the account was given them. */
export function grokSearchFetch(connectionId: string, inner: FetchFunction): FetchFunction {
    return async (input, init) => {
        if (!isResponsesRequest(input, init)) return inner(input, init)
        for (let level = searchLevelOf(connectionId); level < NO_SEARCH_LEVEL; level++) {
            const body = withSearchTools(init!.body as string, SEARCH_LEVELS[level]!)
            if (!body) break
            const response = await inner(input, { ...init, body })
            if (!(await refusesSearch(response))) return response
            await response.body?.cancel()
            refusedSearches.set(connectionId, { level: level + 1, until: Date.now() + REFUSAL_MEMORY_MS })
            logger.warn({ connection: connectionId, status: response.status, searches: SEARCH_LEVELS[level + 1]!.map(tool => tool.type) }, 'grok refused its server-side search: the run goes on with fewer')
        }
        return inner(input, init)
    }
}

function isServerSearch(part: PromptPart): boolean {
    if (part.type !== 'tool-call' && part.type !== 'tool-result') return false
    if (part.toolName === X_SEARCH_TOOL) return part.toolCallId.startsWith(X_SEARCH_CALL_ID)
    return part.toolName === WEB_SEARCH_TOOL && part.toolCallId.startsWith(WEB_SEARCH_CALL_ID)
}

function messageItemId(part: PromptPart): string | null {
    if (part.type !== 'text') return null
    const itemId = (part.providerOptions?.openai as { itemId?: unknown } | undefined)?.itemId
    return typeof itemId === 'string' ? itemId : null
}

// The pieces of one message of xAI that its searches split apart on screen (`searchConverter`) go
// back as the single message xAI wrote. The history may hold them in two assistant messages, cut at
// the searches' results (`withToolResultsInToolMessages`): the map spans the whole prompt.
function rejoinedMessageItems(content: PromptPart[], firstOfItem: Map<string, PromptPart & { type: 'text' }>): PromptPart[] {
    return content.flatMap(part => {
        const itemId = messageItemId(part)
        if (!itemId || part.type !== 'text') return [part]
        const first = firstOfItem.get(itemId)
        if (!first) {
            const copy = { ...part }
            firstOfItem.set(itemId, copy)
            return [copy]
        }
        first.text += part.text
        return []
    })
}

/**
 * xAI's searches are left out of what a request sends back: their results ride in the reasoning it
 * returns, and a stored conversation would send them as functions nobody declared (its history puts
 * every result in a tool message, `withToolResultsInToolMessages`). Measured: the proxy takes the
 * conversation back without them.
 */
export const grokSearchReplayMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    transformParams: async ({ params }) => {
        const firstOfItem = new Map<string, PromptPart & { type: 'text' }>()
        return {
            ...params,
            prompt: params.prompt.flatMap<Prompt[number]>(message => {
                if (message.role !== 'assistant' && message.role !== 'tool') return [message]
                const kept = (message.content as PromptPart[]).filter(part => !isServerSearch(part))
                const content = message.role === 'assistant' ? rejoinedMessageItems(kept, firstOfItem) : kept
                return content.length > 0 || message.content.length === 0 ? [{ ...message, content } as Prompt[number]] : []
            }),
        }
    },
}

// A step's detail is read from its `query` or its `url` (`toolHeadline`): an X call is given one of them.
function xSearchInput(name: string, raw: string): Record<string, unknown> {
    // A custom tool's input is a string, which the SDK serializes once more.
    const once = parseJsonOr(raw, {})
    const parsed = typeof once === 'string' ? parseJsonOr(once, {}) : once
    const input = (parsed && typeof parsed === 'object' ? parsed : {}) as Record<string, unknown>
    if (typeof input.query === 'string' && input.query) return { query: input.query, search: name }
    if (typeof input.post_id === 'string') return { url: `https://x.com/i/status/${input.post_id}`, search: name }
    return { ...input, search: name }
}

function providerSearch(toolCallId: string, toolName: string, input: Record<string, unknown>, result: ToolResultValue): StreamPart[] {
    return [
        { type: 'tool-call', toolCallId, toolName, input: JSON.stringify(input), providerExecuted: true, dynamic: true },
        { type: 'tool-result', toolCallId, toolName, result, dynamic: true },
    ]
}

/**
 * What the OpenAI SDK makes of xAI's searches, turned into the steps a subscription's own search
 * shows (the Claude CLI's WebSearch): run by the provider, never by the loop.
 *
 * - An X search comes back as a `custom_tool_call` (`x_keyword_search`, `x_semantic_search`,
 *   `x_user_search`, `x_thread_fetch`), which the SDK hands over as a call for the loop to run and
 *   which would end the step on `tool-calls`.
 * - A web search is a `web_search_call`, announced before its query is known: it is held until its
 *   result names the query.
 */
function searchConverter() {
    const xCalls = new Set<string>()
    const webCalls = new Set<string>()
    let passedClientCall = false

    // xAI writes the words before its searches and the reply after them under one message id, which
    // the SDK keeps as one text: the reply would show glued to those words, above the steps. A text
    // that goes on after a search is cut there into a text of its own.
    const texts = new Map<string, { id: string; pieces: number; open: boolean; searchedSince: boolean; providerMetadata: TextMetadata }>()
    const searched = () => texts.forEach(text => (text.searchedSince = text.open))
    const nextPiece = (originalId: string, text: { pieces: number }) => `${originalId}:${text.pieces++}`

    // An X app's own tools are named `x_…` too (`x_create_post`): only xAI's call id tells them apart.
    const isXSearch = (toolName: string, callId: string) => toolName.startsWith('x_') && callId.startsWith(X_SEARCH_CALL_ID)

    return {
        convert(part: StreamPart): StreamPart[] {
            switch (part.type) {
                case 'text-start': {
                    const known = texts.get(part.id)
                    if (!known) {
                        texts.set(part.id, { id: part.id, pieces: 1, open: true, searchedSince: false, providerMetadata: part.providerMetadata })
                        return [part]
                    }
                    Object.assign(known, { id: nextPiece(part.id, known), open: true, searchedSince: false, providerMetadata: part.providerMetadata })
                    return [{ ...part, id: known.id }]
                }
                case 'text-delta': {
                    const text = texts.get(part.id)
                    if (!text) return [part]
                    if (!text.searchedSince) return [{ ...part, id: text.id }]
                    const ended: StreamPart = { type: 'text-end', id: text.id, providerMetadata: text.providerMetadata }
                    text.id = nextPiece(part.id, text)
                    text.searchedSince = false
                    return [ended, { type: 'text-start', id: text.id, providerMetadata: text.providerMetadata }, { ...part, id: text.id }]
                }
                case 'text-end': {
                    const text = texts.get(part.id)
                    if (!text) return [part]
                    text.open = false
                    text.searchedSince = false
                    return [{ ...part, id: text.id }]
                }
                case 'tool-input-start':
                    if (part.providerExecuted && part.toolName === WEB_SEARCH_TOOL) webCalls.add(part.id)
                    else if (isXSearch(part.toolName, part.id)) xCalls.add(part.id)
                    else return [part]
                    searched()
                    return []
                case 'tool-input-delta':
                case 'tool-input-end':
                    return xCalls.has(part.id) || webCalls.has(part.id) ? [] : [part]
                case 'tool-call': {
                    if (part.providerExecuted && part.toolName === WEB_SEARCH_TOOL && !part.dynamic) {
                        webCalls.add(part.toolCallId)
                        searched()
                        return []
                    }
                    if (!part.providerExecuted && isXSearch(part.toolName, part.toolCallId)) {
                        xCalls.delete(part.toolCallId)
                        searched()
                        return providerSearch(part.toolCallId, X_SEARCH_TOOL, xSearchInput(part.toolName, part.input), { search: part.toolName })
                    }
                    if (!part.providerExecuted) passedClientCall = true
                    return [part]
                }
                case 'tool-result': {
                    if (!webCalls.has(part.toolCallId)) return [part]
                    webCalls.delete(part.toolCallId)
                    const action = (part.result as { action?: { query?: unknown } } | null)?.action
                    const query = typeof action?.query === 'string' ? action.query : ''
                    return providerSearch(part.toolCallId, WEB_SEARCH_TOOL, query ? { query } : {}, part.result)
                }
                case 'finish':
                    return [part.finishReason.unified === 'tool-calls' && !passedClientCall ? { ...part, finishReason: { ...part.finishReason, unified: 'stop' } } : part]
                default:
                    return [part]
            }
        },
    }
}

export const grokServerSearchMiddleware: LanguageModelMiddleware = {
    specificationVersion: 'v3',
    async wrapStream({ doStream }) {
        const result = await doStream()
        const converter = searchConverter()
        return {
            ...result,
            stream: result.stream.pipeThrough(
                new TransformStream<StreamPart, StreamPart>({
                    transform(part, controller) {
                        for (const converted of converter.convert(part)) controller.enqueue(converted)
                    },
                }),
            ),
        }
    },
    async wrapGenerate({ doGenerate }) {
        const result = await doGenerate()
        const converter = searchConverter()
        const content = result.content.flatMap(part => converter.convert(part as StreamPart) as ContentPart[])
        const finish = converter.convert({ type: 'finish', finishReason: result.finishReason, usage: result.usage } as StreamPart)[0] as Extract<StreamPart, { type: 'finish' }>
        return { ...result, content, finishReason: finish.finishReason }
    },
}
