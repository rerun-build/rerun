import { afterEach, describe, expect, it, vi } from 'vitest'
import { meteredFetch } from './openrouter-usage'

const answer = { choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.001 } }

// What `fetch` hands back from a gzipped OpenRouter answer: the body already decoded, the headers
// still describing the compressed one.
function decodedGzipAnswer(): Response {
    return new Response(JSON.stringify(answer), { status: 200, headers: { 'content-type': 'application/json', 'content-encoding': 'gzip', 'content-length': '123' } })
}

describe('meteredFetch', () => {
    afterEach(() => {
        vi.restoreAllMocks()
    })

    it('stops announcing a compression the non-streamed body no longer has', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => decodedGzipAnswer())

        const res = await meteredFetch(() => {})('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(res.headers.get('content-encoding')).toBeNull()
        expect(res.headers.get('content-length')).toBeNull()
        expect(res.headers.get('content-type')).toBe('application/json')
        expect(await res.json()).toEqual(answer)
    })

    it('reads the cost of a non-streamed answer', async () => {
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => decodedGzipAnswer())
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage).toHaveBeenCalledWith(answer.usage)
    })

    it('adds what the provider billed on our own key to the fee OpenRouter charged', async () => {
        const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.0001, is_byok: true, cost_details: { upstream_inference_cost: 0.002 } }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.0021, 10)
    })

    it('keeps the cost as it is when the call did not run on our own key', async () => {
        const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.002, cost_details: { upstream_inference_cost: null } }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage).toHaveBeenCalledWith(usage)
    })

    // Off our key, OpenRouter repeats what it charged as the provider bill: counting both doubled the debit.
    it('counts a call that did not run on our own key once', async () => {
        const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.002, is_byok: false, cost_details: { upstream_inference_cost: 0.002 } }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.002, 10)
    })

    it('counts a streamed call that did not run on our own key once', async () => {
        const frames = [
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'hi' } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.002, is_byok: false, cost_details: { upstream_inference_cost: 0.002 } } })}\n\n`,
            'data: [DONE]\n\n',
        ]
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }))
        const onUsage = vi.fn()

        const res = await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(await res.text()).toBe(frames.join(''))
        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.002, 10)
    })

    it('counts the two amounts once when OpenRouter does not say how the call was routed and they are equal', async () => {
        const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.002, cost_details: { upstream_inference_cost: 0.002 } }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.002, 10)
    })

    it('adds the provider bill when OpenRouter does not say how the call was routed and the amounts differ', async () => {
        const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.0001, cost_details: { upstream_inference_cost: 0.002 } }
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
        const onUsage = vi.fn()

        await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.0021, 10)
    })

    it('adds the provider bill read off the last frame of a stream', async () => {
        const frames = [
            `data: ${JSON.stringify({ choices: [{ delta: { content: 'hi' } }] })}\n\n`,
            `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 2, cost: 0.0001, is_byok: true, cost_details: { upstream_inference_cost: 0.002 } } })}\n\n`,
            'data: [DONE]\n\n',
        ]
        vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(frames.join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } }))
        const onUsage = vi.fn()

        const res = await meteredFetch(onUsage)('https://openrouter.test', { method: 'POST', body: '{}' })

        expect(await res.text()).toBe(frames.join(''))
        expect(onUsage).toHaveBeenCalledTimes(1)
        expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.0021, 10)
    })

    describe('with a billed cost', () => {
        const byOneAndAQuarter = (costMicros: number) => Math.round(costMicros * 1.25)

        it('hands on the billed cost of a non-streamed answer, and reads ours', async () => {
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => decodedGzipAnswer())
            const onUsage = vi.fn()

            const res = await meteredFetch(onUsage, { billedMicros: byOneAndAQuarter })('https://openrouter.test', { method: 'POST', body: '{}' })

            expect(await res.json()).toEqual({ ...answer, usage: { ...answer.usage, cost: 0.00125 } })
            expect(onUsage).toHaveBeenCalledWith(answer.usage)
        })

        it('folds the provider bill into the billed cost, so nothing adds it twice', async () => {
            const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.0004, is_byok: true, cost_details: { upstream_inference_cost: 0.0036 } }
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))

            const res = await meteredFetch(() => {}, { billedMicros: byOneAndAQuarter })('https://openrouter.test', { method: 'POST', body: '{}' })

            expect((await res.json()).usage).toEqual({ ...usage, cost: 0.005, cost_details: { upstream_inference_cost: null } })
        })

        it('bills a call that did not run on our own key on its cost alone', async () => {
            const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.002, is_byok: false, cost_details: { upstream_inference_cost: 0.002 } }
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ choices: [], usage }))
            const onUsage = vi.fn()

            const res = await meteredFetch(onUsage, { billedMicros: byOneAndAQuarter })('https://openrouter.test', { method: 'POST', body: '{}' })

            expect((await res.json()).usage).toEqual({ ...usage, cost: 0.0025, cost_details: { upstream_inference_cost: null } })
            expect(onUsage.mock.calls[0]?.[0].cost).toBeCloseTo(0.002, 10)
        })

        it('rewrites only the usage frame of a stream, cut anywhere, its last line without a newline', async () => {
            const delta = `data: ${JSON.stringify({ choices: [{ delta: { content: 'hi' } }] })}\n\n`
            const usage = { prompt_tokens: 10, completion_tokens: 2, cost: 0.002 }
            const body = `${delta}data: ${JSON.stringify({ choices: [], usage })}\n\ndata: [DONE]`
            const encoder = new TextEncoder()
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    for (let at = 0; at < body.length; at += 7) controller.enqueue(encoder.encode(body.slice(at, at + 7)))
                    controller.close()
                },
            })
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }))
            const onUsage = vi.fn()

            const res = await meteredFetch(onUsage, { billedMicros: byOneAndAQuarter })('https://openrouter.test', { method: 'POST', body: '{}' })

            expect(await res.text()).toBe(`${delta}data: ${JSON.stringify({ choices: [], usage: { ...usage, cost: 0.0025 } })}\n\ndata: [DONE]`)
            expect(onUsage).toHaveBeenCalledWith(usage)
        })
    })

    it('asks OpenRouter for the cost', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => decodedGzipAnswer())

        await meteredFetch(() => {})('https://openrouter.test', { method: 'POST', body: JSON.stringify({ model: 'm' }) })

        const sent = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string)
        expect(sent).toEqual({ model: 'm', usage: { include: true } })
    })
})
