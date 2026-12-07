import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { decide, requestDecisions } from './decisions'

const QUESTIONS = { pick: { type: 'choice' as const, instructions: 'Pick one', criteria: { a: 'A', b: 'B' } } }
const answered = () => new Response(JSON.stringify({ answers: { pick: { choice: 'a' } }, usage: { input_tokens: 12, cost: 0.002 } }), { status: 200 })

function hangsUntilAborted() {
    return vi.fn((_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason))))
}

beforeEach(() => vi.stubEnv('OPENROUTER_API_KEY', 'or-key'))
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
})

describe('requestDecisions', () => {
    it('posts the model, the state and the questions with the key, and returns the answers and the usage', async () => {
        const fetch = vi.fn(async () => answered())
        vi.stubGlobal('fetch', fetch)
        const response = await requestDecisions('typesafe/jev-1.13', { company: 'Acme' }, QUESTIONS, { timeoutMs: 1000 })
        expect(response).toEqual({ answers: { pick: { choice: 'a' } }, usage: { input_tokens: 12, cost: 0.002 } })
        const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
        expect(url).toBe('https://openrouter.ai/api/alpha/decisions')
        expect(new Headers(init.headers).get('Authorization')).toBe('Bearer or-key')
        expect(JSON.parse(String(init.body))).toEqual({ model: 'typesafe/jev-1.13', state: { company: 'Acme' }, questions: QUESTIONS })
        expect(init.signal).toBeInstanceOf(AbortSignal)
    })

    it('tries a 429 or a 5xx again until the attempts are spent, then throws with the status', async () => {
        const fetch = vi.fn(async () => new Response('busy', { status: 503 }))
        vi.stubGlobal('fetch', fetch)
        await expect(requestDecisions('m', {}, QUESTIONS, { timeoutMs: 1000, attempts: 3 })).rejects.toThrow('Jev 503: busy')
        expect(fetch).toHaveBeenCalledTimes(3)
    })

    it('returns the answer that comes after a retry', async () => {
        const fetch = vi.fn().mockResolvedValueOnce(new Response('slow down', { status: 429 })).mockResolvedValueOnce(answered())
        vi.stubGlobal('fetch', fetch)
        expect((await requestDecisions('m', {}, QUESTIONS, { timeoutMs: 1000, attempts: 2 })).answers).toEqual({ pick: { choice: 'a' } })
        expect(fetch).toHaveBeenCalledTimes(2)
    })

    it('never tries a 4xx refusal again', async () => {
        const fetch = vi.fn(async () => new Response('bad request', { status: 400 }))
        vi.stubGlobal('fetch', fetch)
        await expect(requestDecisions('m', {}, QUESTIONS, { timeoutMs: 1000, attempts: 3 })).rejects.toThrow('Jev 400')
        expect(fetch).toHaveBeenCalledTimes(1)
    })

    it('gives up on an endpoint that does not answer in time', async () => {
        vi.stubGlobal('fetch', hangsUntilAborted())
        await expect(requestDecisions('m', {}, QUESTIONS, { timeoutMs: 20 })).rejects.toThrow()
    })

    it('throws without a key, before any request', async () => {
        vi.stubEnv('OPENROUTER_API_KEY', '')
        const fetch = vi.fn()
        vi.stubGlobal('fetch', fetch)
        await expect(requestDecisions('m', {}, QUESTIONS, { timeoutMs: 1000 })).rejects.toThrow('OPENROUTER_API_KEY')
        expect(fetch).not.toHaveBeenCalled()
    })
})

describe('decide', () => {
    it('returns the answers', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => answered()))
        expect(await decide('m', {}, QUESTIONS, 1000)).toEqual({ pick: { choice: 'a' } })
    })

    it('returns null instead of throwing: no key, a refusal, no answer in time, no answers', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('busy', { status: 429 })))
        expect(await decide('m', {}, QUESTIONS, 1000)).toBeNull()

        vi.stubGlobal('fetch', hangsUntilAborted())
        expect(await decide('m', {}, QUESTIONS, 20)).toBeNull()

        vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200 })))
        expect(await decide('m', {}, QUESTIONS, 1000)).toBeNull()

        vi.stubEnv('OPENROUTER_API_KEY', '')
        expect(await decide('m', {}, QUESTIONS, 1000)).toBeNull()
    })
})
