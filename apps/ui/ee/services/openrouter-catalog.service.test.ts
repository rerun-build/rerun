import { afterEach, describe, expect, it, vi } from 'vitest'

import { listOpenRouterModels } from './openrouter-catalog.service'

afterEach(() => vi.restoreAllMocks())

describe('listOpenRouterModels', () => {
    it("reads OpenRouter's list once an hour, prices per million tokens", async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ data: [{ id: 'openai/gpt-x', name: 'OpenAI: GPT X', context_length: 400_000, pricing: { prompt: '0.00000125', completion: '0.00001' } }] }))

        const models = await listOpenRouterModels(1_000)
        await listOpenRouterModels(1_000 + 30 * 60_000)

        expect(models).toEqual([{ id: 'openai/gpt-x', name: 'OpenAI: GPT X', contextLength: 400_000, inputUsdPerMillion: 1.25, outputUsdPerMillion: 10 }])
        expect(fetchMock).toHaveBeenCalledTimes(1)
    })
})
