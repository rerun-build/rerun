import { describe, expect, it, vi } from 'vitest'
import { googleFetch } from './google-fetch.js'

// Google's 429 bodies as a customer's box received them (RER-1158), in the JSON the API sends.
const HEAD = 'You exceeded your current quota, please check your plan and billing details. For more information on this error, head to: https://aistudio.google.com/docs/rate-limits.'
const quotaBody = (lines: string[], retry: string, retryDelay: string) =>
    JSON.stringify({
        error: {
            code: 429,
            message: `${HEAD}\n${lines.map(line => `* Quota exceeded for metric: generativelanguage.googleapis.com/${line}`).join('\n')}\nPlease retry in ${retry}.`,
            status: 'RESOURCE_EXHAUSTED',
            details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay }],
        },
    })

const PER_MINUTE = quotaBody(['generate_content_free_tier_input_token_count, limit: 250000, model: gemini-3.5-flash-lite, description: Generate content input tokens per minute limit exceeded on Free Tier.'], '16.049627195s', '16s')
const PER_DAY = quotaBody(['generate_content_free_tier_requests, limit: 20, model: gemini-3.6-flash, description: Generate content requests per day limit exceeded on Free Tier.'], '25m50.372990791s', '1550s')
const NO_FREE_TIER = quotaBody(
    [
        'generate_content_free_tier_input_token_count, limit: 0, model: gemini-4-carbon, description: Generate content input tokens per minute limit exceeded on Free Tier.',
        'generate_content_free_tier_requests, limit: 0, model: gemini-4-carbon, description: Generate content requests per day limit exceeded on Free Tier.',
    ],
    '20m53.732797536s',
    '1253s',
)

const url = 'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:streamGenerateContent'

function answeringInTurn(...answers: Array<string | 'ok'>) {
    return vi.fn(async () => {
        const next = answers.shift() ?? 'ok'
        if (next === 'ok') return new Response('{"candidates":[]}', { status: 200, headers: { 'Content-Type': 'application/json' } })
        return new Response(next, { status: 429, headers: { 'Content-Type': 'application/json' } })
    })
}

async function fetchThrough(inner: ReturnType<typeof answeringInTurn>) {
    const waits: number[] = []
    const response = await googleFetch(inner as unknown as typeof fetch, async ms => void waits.push(ms))(url, { method: 'POST', body: '{}' })
    return { response, waits, requests: inner.mock.calls.length }
}

describe('googleFetch on a 429', () => {
    it('waits out the per-minute quota for as long as Google asks, then goes through', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn(PER_MINUTE, 'ok'))
        expect(response.status).toBe(200)
        expect(waits).toEqual([16_000])
        expect(requests).toBe(2)
    })

    it('reads the sentence when the RetryInfo detail is missing', async () => {
        const withoutDetail = JSON.stringify({ error: { ...JSON.parse(PER_MINUTE).error, details: [] } })
        const { waits } = await fetchThrough(answeringInTurn(withoutDetail, 'ok'))
        expect(waits).toHaveLength(1)
        expect(waits[0]).toBeCloseTo(16_049.6, 0)
    })

    it('hands the per-minute 429 over once a minute of waiting is spent', async () => {
        const { response, waits, requests } = await fetchThrough(answeringInTurn(PER_MINUTE, PER_MINUTE, PER_MINUTE, PER_MINUTE, 'ok'))
        expect(response.status).toBe(429)
        expect(waits).toEqual([16_000, 16_000, 16_000])
        expect(requests).toBe(4)
    })

    it('hands the per-day quota and a model outside the free tier over at once', async () => {
        for (const body of [PER_DAY, NO_FREE_TIER]) {
            const { response, waits, requests } = await fetchThrough(answeringInTurn(body, 'ok'))
            expect(response.status).toBe(429)
            expect(await response.text()).toBe(body)
            expect(waits).toEqual([])
            expect(requests).toBe(1)
        }
    })

    it('stops waiting when the run is stopped', async () => {
        const inner = answeringInTurn(PER_MINUTE, 'ok')
        const stop = new AbortController()
        const waiting = googleFetch(inner as unknown as typeof fetch)(url, { method: 'POST', body: '{}', signal: stop.signal })
        await vi.waitFor(() => expect(inner).toHaveBeenCalledTimes(1))
        stop.abort()
        await expect(waiting).rejects.toMatchObject({ name: 'AbortError' })
        expect(inner).toHaveBeenCalledTimes(1)
    })
})
