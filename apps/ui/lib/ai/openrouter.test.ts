import { generateText } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { lightModel } from './openrouter'

function answerWith(text: string) {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ id: 'gen-1', created: 1, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
}

const sentBy = (fetchMock: ReturnType<typeof answerWith>) => {
    const [url, init] = fetchMock.mock.calls[0]
    return { url: String(url), body: JSON.parse(String(init?.body)) as { model: string; models: string[]; reasoning: unknown; provider?: { only: string[] } } }
}

afterEach(() => vi.unstubAllGlobals())

describe('lightModel', () => {
    it('runs DeepSeek without its thinking, on hosts in the United States, with Haiku behind it', async () => {
        const fetchMock = answerWith('Late quotes')
        const { text } = await generateText({ model: lightModel(), prompt: 'x' })
        const { url, body } = sentBy(fetchMock)

        expect(text).toBe('Late quotes')
        expect(url).toBe('https://openrouter.ai/api/v1/chat/completions')
        expect(body.model).toMatch(/^deepseek\//)
        expect(body.models).toEqual([body.model, 'anthropic/claude-haiku-5.5'])
        expect(body.reasoning).toEqual({ enabled: false })
        expect(body.provider?.only).toContain('anthropic')
        for (const host of ['deepseek', 'baidu', 'alibaba', 'siliconflow/fp8', 'streamlake/fp8']) expect(body.provider?.only).not.toContain(host)
    })

    it('leaves the hosts to the route of a workspace that picked its region', async () => {
        const fetchMock = answerWith('Late quotes')
        await generateText({ model: lightModel('eu'), prompt: 'x' })
        const { url, body } = sentBy(fetchMock)

        expect(url).toBe('https://eu.openrouter.ai/api/v1/chat/completions')
        expect(body.provider).toBeUndefined()
        expect(body.reasoning).toEqual({ enabled: false })
    })
})
