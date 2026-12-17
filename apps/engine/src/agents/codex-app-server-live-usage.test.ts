import { fileURLToPath } from 'node:url'
import { createCodexAppServer } from 'ai-sdk-provider-codex-cli'
import { describe, expect, it } from 'vitest'

const fakeServer = fileURLToPath(new URL('./__fixtures__/fake-codex-app-server.mjs', import.meta.url))

describe('the usage a Codex turn reports as it goes', () => {
    it('sends the usage of the turn, not of its thread, after each model call, before the turn is stopped', async () => {
        const provider = createCodexAppServer({ defaultSettings: { codexPath: fakeServer, minCodexVersion: '0.144.0', logger: false, env: { FAKE_CODEX_TURN_USAGE: '1' } } })
        const parts: Array<{ type: string; rawValue?: unknown }> = []
        const stop = new AbortController()
        let ended: unknown
        try {
            const { stream } = await provider('gpt-5.6-sol').doStream({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'go' }] }], abortSignal: stop.signal })
            for await (const part of stream as unknown as AsyncIterable<{ type: string; rawValue?: unknown }>) {
                parts.push(part)
                if (parts.filter(seen => seen.type === 'raw').length === 2) stop.abort()
            }
        } catch (error) {
            ended = error
        } finally {
            await provider.close()
        }

        const usages = parts.filter(part => part.type === 'raw').map(part => (part.rawValue as { rerunTurnUsage: unknown }).rerunTurnUsage)
        expect(usages).toEqual([
            expect.objectContaining({ inputTokens: { total: 300, noCache: 100, cacheRead: 200, cacheWrite: 0 }, outputTokens: expect.objectContaining({ total: 20, reasoning: 5 }) }),
            expect.objectContaining({ inputTokens: { total: 700, noCache: 200, cacheRead: 500, cacheWrite: 0 }, outputTokens: expect.objectContaining({ total: 50, reasoning: 10 }) }),
        ])
        expect(String(ended)).toContain('aborted')
    }, 15_000)
})
