import { createOpenAI } from '@ai-sdk/openai'
import { APICallError, generateText, streamText, wrapLanguageModel } from 'ai'
import { describe, expect, it, vi } from 'vitest'
import { customEndpointFetch, ownAttemptsMiddleware } from './custom-endpoint-fetch.js'
import { opencodeChatReasoningMiddleware } from './opencode-stream.js'
import { classifyProviderError } from '../runtime/provider-errors.js'

const XAI_NO_CREDITS = 'Your team 4021a7 has either used all available credits or reached its monthly spending limit.'

function answering(status: number, body: string, statusText = '') {
    return vi.fn(async () => new Response(body, { status, statusText, headers: { 'Content-Type': 'application/json', 'Content-Length': String(body.length) } }))
}

async function refusalOf(inner: ReturnType<typeof answering>): Promise<unknown> {
    const provider = createOpenAI({ apiKey: 'k', baseURL: 'https://api.x.ai/v1', fetch: customEndpointFetch(inner as unknown as typeof fetch) })
    return generateText({ model: provider.chat('grok-4.7'), prompt: 'hi', maxRetries: 0 }).catch(error => error)
}

describe('customEndpointFetch', () => {
    it("keeps xAI's own sentence on a 402 instead of the bare status text", async () => {
        const error = await refusalOf(answering(402, JSON.stringify({ code: 'The caller does not have permission to execute the specified operation', error: XAI_NO_CREDITS }), 'Payment Required'))
        expect(APICallError.isInstance(error)).toBe(true)
        expect((error as Error).message).toBe(`Custom endpoint refused the request: ${XAI_NO_CREDITS}`)
        expect((error as APICallError).statusCode).toBe(402)
        expect(classifyProviderError('custom', error)).not.toBe('rerun_budget_exhausted')
    })

    it('names the status when the 402 has no body', async () => {
        const error = await refusalOf(answering(402, '', 'Payment Required'))
        expect((error as Error).message).toBe('Custom endpoint refused the request: Payment Required')
    })

    it('names the status when a proxy answers the 402 with a page', async () => {
        const error = await refusalOf(answering(402, '<!DOCTYPE html><html><body><h1>Payment required</h1></body></html>', 'Payment Required'))
        expect((error as Error).message).toBe('Custom endpoint refused the request: Payment Required')
    })

    it('keeps a long plain answer down to a sentence', async () => {
        const error = await refusalOf(answering(402, 'x'.repeat(5_000), 'Payment Required'))
        expect((error as Error).message).toBe(`Custom endpoint refused the request: ${'x'.repeat(500)}…`)
    })

    it('leaves any other answer untouched', async () => {
        const down = await customEndpointFetch(answering(500, '{"error":"down"}') as unknown as typeof fetch)('https://api.x.ai/v1/chat/completions')
        expect(down.status).toBe(500)
        expect(await down.text()).toBe('{"error":"down"}')

        const ok = await customEndpointFetch(answering(200, '{"ok":true}') as unknown as typeof fetch)('https://api.x.ai/v1/chat/completions')
        expect(await ok.text()).toBe('{"ok":true}')
    })

    it('waits as long as a slow local model needs', async () => {
        const inner = answering(200, '{}')
        await customEndpointFetch(inner as unknown as typeof fetch)('http://localhost:11434/v1/chat/completions')
        const init = (inner.mock.calls[0] as unknown as [string, RequestInit & { dispatcher?: unknown }])[1]
        expect(init.dispatcher).toBeDefined()
    })
})

describe('customEndpointFetch on a 429', () => {
    const RATE_LIMITED = '{"error":{"code":"429","message":"exceeded token rate limit"}}'
    const url = 'https://gpt.openai.azure.com/openai/v1/chat/completions'

    // Each call takes the next answer: the headers of a 429, or 'ok' for a 200.
    function answeringInTurn(...answers: Array<Record<string, string> | 'ok'>) {
        return vi.fn(async () => {
            const next = answers.shift() ?? 'ok'
            if (next === 'ok') return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } })
            return new Response(RATE_LIMITED, { status: 429, headers: { 'Content-Type': 'application/json', ...next } })
        })
    }

    async function fetchThrough(inner: ReturnType<typeof answeringInTurn>, signal?: AbortSignal) {
        const waits: number[] = []
        const response = await customEndpointFetch(inner as unknown as typeof fetch, async ms => void waits.push(ms))(url, { method: 'POST', body: '{}', signal })
        return { response, waits, requests: inner.mock.calls.length }
    }

    it('waits what the server asks for and goes through once the quota refills', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn({ 'retry-after': '20' }, { 'retry-after': '20' }, { 'retry-after': '20' }, 'ok'))
        expect(response.status).toBe(200)
        expect(waits).toEqual([20_000, 20_000, 20_000])
        expect(requests).toBe(4)
    })

    it('reads retry-after-ms first', async () => {
        const { waits } = await fetchThrough(answeringInTurn({ 'retry-after-ms': '3500', 'retry-after': '4' }, 'ok'))
        expect(waits).toEqual([3_500])
    })

    it('waits a little even when the server asks for nothing', async () => {
        const { waits } = await fetchThrough(answeringInTurn({ 'retry-after': '0' }, 'ok'))
        expect(waits).toEqual([2_000])
    })

    it('hands the 429 over at once when the server asks past its patience', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn({ 'retry-after': '90' }, 'ok'))
        expect(response.status).toBe(429)
        expect(await response.text()).toBe(RATE_LIMITED)
        expect(waits).toEqual([])
        expect(requests).toBe(1)
    })

    it('backs off further when the server keeps asking for nothing', async () => {
        const { waits } = await fetchThrough(answeringInTurn({ 'retry-after': '0' }, { 'retry-after': '0' }, { 'retry-after': '0' }, 'ok'))
        expect(waits).toEqual([2_000, 4_000, 8_000])
    })

    it('hands a spent account over at once', async () => {
        const spent = '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota."}}'
        const inner = vi.fn(async () => new Response(spent, { status: 429, headers: { 'Content-Type': 'application/json' } }))
        const { response, waits, requests } = await fetchThrough(inner as unknown as ReturnType<typeof answeringInTurn>)
        expect(response.status).toBe(429)
        expect(await response.text()).toBe(spent)
        expect(waits).toEqual([])
        expect(requests).toBe(1)
    })

    it('backs off on its own without a header', async () => {
        const { waits } = await fetchThrough(answeringInTurn({}, {}, 'ok'))
        expect(waits).toEqual([2_000, 4_000])
    })

    it('hands the 429 over once its patience is spent', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn({ 'retry-after': '30' }, { 'retry-after': '30' }, { 'retry-after': '30' }, 'ok'))
        expect(response.status).toBe(429)
        expect(await response.text()).toBe(RATE_LIMITED)
        expect(waits).toEqual([30_000, 30_000])
        expect(requests).toBe(3)
    })

    it('stops waiting when the run is stopped', async () => {
        const inner = answeringInTurn({ 'retry-after': '20' }, 'ok')
        const stop = new AbortController()
        const waiting = customEndpointFetch(inner as unknown as typeof fetch)(url, { method: 'POST', body: '{}', signal: stop.signal })
        await vi.waitFor(() => expect(inner).toHaveBeenCalledTimes(1))
        stop.abort()
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        expect(inner).toHaveBeenCalledTimes(1)
    })
})

describe('customEndpointFetch with the attempts its owner set (RER-1514)', () => {
    const url = 'http://flaky.example/v1/chat/completions'
    const TEN_AT_THIRTY = { attempts: 10, delayMs: 30_000 }

    // Each call takes the next answer: a status with its headers, a cut, or 'ok' for a 200.
    type Answer = { status: number; headers?: Record<string, string>; body?: string } | 'cut' | 'ok'
    function answeringInTurn(...answers: Answer[]) {
        return vi.fn(async () => {
            const next = answers.shift() ?? 'ok'
            if (next === 'ok') return new Response('{"ok":true}', { status: 200, headers: { 'Content-Type': 'application/json' } })
            if (next === 'cut') throw new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) })
            return new Response(next.body ?? '{"error":"down"}', { status: next.status, headers: { 'Content-Type': 'application/json', ...next.headers } })
        })
    }

    async function fetchThrough(inner: ReturnType<typeof answeringInTurn>, retry: { attempts: number; delayMs: number } | null) {
        const waits: number[] = []
        const response = await customEndpointFetch(inner as unknown as typeof fetch, async ms => void waits.push(ms), retry)(url, { method: 'POST', body: '{}' })
        return { response, waits, requests: inner.mock.calls.length }
    }

    it('waits out a 503 that lasts a minute and a half', async () => {
        const down = { status: 503 }
        const { response, waits, requests } = await fetchThrough(answeringInTurn(down, down, down, 'ok'), TEN_AT_THIRTY)
        expect(response.status).toBe(200)
        expect(waits).toEqual([30_000, 60_000, 60_000])
        expect(requests).toBe(4)
    })

    it('takes the wait a 429 asks for when it is longer', async () => {
        const { response, waits } = await fetchThrough(answeringInTurn({ status: 429, headers: { 'retry-after': '45' } }, { status: 429, headers: { 'retry-after': '45' } }, 'ok'), TEN_AT_THIRTY)
        expect(response.status).toBe(200)
        expect(waits).toEqual([45_000, 45_000])
    })

    it('waits a rate limit out within each attempt, as long as without the setting', async () => {
        const busy = { status: 429 }
        const { response, waits, requests } = await fetchThrough(answeringInTurn(busy, busy, busy, busy, busy, 'ok'), { attempts: 3, delayMs: 2_000 })
        expect(response.status).toBe(200)
        expect(waits).toEqual([2_000, 4_000, 8_000, 16_000, 2_000])
        expect(requests).toBe(6)
    })

    it('tries again on any server error, a gateway of Cloudflare in front of a restart included', async () => {
        const { response, waits } = await fetchThrough(answeringInTurn({ status: 521 }, { status: 409 }, 'ok'), { attempts: 5, delayMs: 2_000 })
        expect(response.status).toBe(200)
        expect(waits).toEqual([2_000, 4_000])
    })

    it('tries again after a cut connection', async () => {
        const { response, waits } = await fetchThrough(answeringInTurn('cut', { status: 502 }, 'ok'), { attempts: 5, delayMs: 2_000 })
        expect(response.status).toBe(200)
        expect(waits).toEqual([2_000, 4_000])
    })

    it('hands the last answer over once every attempt is spent', async () => {
        const down = { status: 503 }
        const { response, waits, requests } = await fetchThrough(answeringInTurn(down, down, down, down), { attempts: 3, delayMs: 2_000 })
        expect(response.status).toBe(503)
        expect(waits).toEqual([2_000, 4_000])
        expect(requests).toBe(3)
    })

    it('throws the last cut once every attempt is spent', async () => {
        await expect(fetchThrough(answeringInTurn('cut', 'cut', 'cut'), { attempts: 3, delayMs: 2_000 })).rejects.toThrow('fetch failed')
    })

    it('hands over at once what waiting does not fix', async () => {
        const spent = { status: 429, body: '{"error":{"code":"insufficient_quota","message":"You exceeded your current quota."}}' }
        for (const answer of [{ status: 400 }, { status: 401 }, spent, { status: 503, headers: { 'retry-after': '600' } }]) {
            const { response, waits, requests } = await fetchThrough(answeringInTurn(answer, 'ok'), TEN_AT_THIRTY)
            expect(response.status).toBe(answer.status)
            expect(waits).toEqual([])
            expect(requests).toBe(1)
        }
    })

    it('leaves a 503 to the SDK without the setting', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn({ status: 503 }, 'ok'), null)
        expect(response.status).toBe(503)
        expect(waits).toEqual([])
        expect(requests).toBe(1)
    })

    it('sends a request no more than the attempts set, whatever calls the model', async () => {
        const inner = answeringInTurn(...Array.from({ length: 12 }, () => ({ status: 503 })))
        const provider = createOpenAI({ apiKey: 'k', baseURL: 'http://flaky.example/v1', fetch: customEndpointFetch(inner as unknown as typeof fetch, async () => {}, { attempts: 3, delayMs: 2_000 }) })
        const model = wrapLanguageModel({ model: provider.chat('llama'), middleware: [ownAttemptsMiddleware] })

        const error = await generateText({ model, prompt: 'hi' }).catch((failure: unknown) => failure)

        expect(error).toMatchObject({ statusCode: 503, isRetryable: false })
        expect(inner).toHaveBeenCalledTimes(3)
    })

    it('stops waiting when the run is stopped', async () => {
        const inner = answeringInTurn({ status: 503 }, 'ok')
        const stop = new AbortController()
        const waiting = customEndpointFetch(inner as unknown as typeof fetch, undefined, TEN_AT_THIRTY)(url, { method: 'POST', body: '{}', signal: stop.signal })
        await vi.waitFor(() => expect(inner).toHaveBeenCalledTimes(1))
        stop.abort()
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        expect(inner).toHaveBeenCalledTimes(1)
    })
})

const mistralChunk = (delta: object, finish: string | null = null) =>
    `data: ${JSON.stringify({ id: 'c50a', object: 'chat.completion.chunk', created: 1795345903, model: 'mistral-large-latest', choices: [{ index: 0, delta, finish_reason: finish }], p: 'abcdef' })}\n\n`
const thinking = (text: string) => ({ type: 'thinking', thinking: [{ type: 'text', text }], closed: true })

// Chunks of a real `mistral-large-latest` stream (Mistral Large 4, 22/11/2026), shortened.
const MISTRAL_THINKING_STREAM = [
    mistralChunk({ role: 'assistant', content: '' }),
    mistralChunk({ content: [thinking('The user said hi.')] }),
    mistralChunk({ content: [thinking(' Let me go with "Hi there."')] }),
    mistralChunk({ content: [{ type: 'thinking', thinking: [] }, { type: 'text', text: 'Hi there.' }] }),
    mistralChunk({ content: '' }, 'stop'),
    'data: [DONE]\n\n',
].join('')

function streaming(sse: string) {
    const bytes = new TextEncoder().encode(sse)
    const cut = sse.indexOf('Let me go')
    return vi.fn(async () => new Response(new ReadableStream({
        start(controller) {
            controller.enqueue(bytes.slice(0, cut))
            controller.enqueue(bytes.slice(cut))
            controller.close()
        },
    }), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
}

function mistralModel(inner: ReturnType<typeof vi.fn>) {
    const provider = createOpenAI({ apiKey: 'k', baseURL: 'https://api.mistral.ai/v1', fetch: customEndpointFetch(inner as unknown as typeof fetch) })
    return wrapLanguageModel({ model: provider.chat('mistral-large-latest'), middleware: [opencodeChatReasoningMiddleware] })
}

describe('customEndpointFetch on a reasoning model that sends its content as parts', () => {
    it("streams Mistral's thinking as reasoning and its text as the answer", async () => {
        const result = streamText({ model: mistralModel(streaming(MISTRAL_THINKING_STREAM)), prompt: 'hi', maxRetries: 0 })
        let text = ''
        let reasoning = ''
        const errors: unknown[] = []
        for await (const part of result.fullStream) {
            if (part.type === 'text-delta') text += part.text
            else if (part.type === 'reasoning-delta') reasoning += part.text
            else if (part.type === 'error') errors.push(part.error)
        }
        expect(errors).toEqual([])
        expect(text).toBe('Hi there.')
        expect(reasoning).toBe('The user said hi. Let me go with "Hi there."')
    })

    it("reads the answer of a one-shot call out of Mistral's parts", async () => {
        const body = JSON.stringify({
            id: 'c50a', object: 'chat.completion', created: 1795345903, model: 'mistral-large-latest',
            choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', tool_calls: null, content: [thinking('A short title.'), { type: 'text', text: 'Greeting' }] } }],
            usage: { prompt_tokens: 17, total_tokens: 30, completion_tokens: 13 },
        })
        const result = await generateText({ model: mistralModel(answering(200, body)), prompt: 'title', maxRetries: 0 })
        expect(result.text).toBe('Greeting')
    })

    it('passes a stream of plain strings through byte for byte', async () => {
        const sse = [mistralChunk({ role: 'assistant', content: 'Hel' }), mistralChunk({ content: 'lo', reasoning_content: 'hm' }, 'stop'), 'data: [DONE]\n\n'].join('')
        const response = await customEndpointFetch(streaming(sse) as unknown as typeof fetch)('https://api.deepseek.com/v1/chat/completions')
        expect(await response.text()).toBe(sse)
    })
})
