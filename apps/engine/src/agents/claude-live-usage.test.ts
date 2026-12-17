import { describe, expect, it, vi } from 'vitest'

// The SDK is a dependency of the provider, not of the engine: it is reached from the provider's folder.
const { sdkPath } = vi.hoisted(() => {
    const { createRequire } = process.getBuiltinModule('node:module')
    const provider = createRequire(import.meta.url).resolve('ai-sdk-provider-claude-code')
    return { sdkPath: createRequire(provider).resolve('@anthropic-ai/claude-agent-sdk') }
})

const streamEvent = (event: unknown, parentToolUseId: string | null = null) => ({ type: 'stream_event', event, parent_tool_use_id: parentToolUseId, uuid: crypto.randomUUID(), session_id: 's' })
const callStart = (usage: Record<string, unknown>) => streamEvent({ type: 'message_start', message: { id: crypto.randomUUID(), type: 'message', role: 'assistant', content: [], usage } })
const callEnd = (outputTokens: number) => streamEvent({ type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: outputTokens } })

// Two model calls of the turn, a call of a sub-agent in between, then the CLI dies before its result.
vi.mock(sdkPath, () => ({
    query: () => ({
        async *[Symbol.asyncIterator]() {
            yield callStart({ input_tokens: 2, output_tokens: 16, cache_read_input_tokens: 100, cache_creation_input_tokens: 50, cache_creation: { ephemeral_5m_input_tokens: 50, ephemeral_1h_input_tokens: 0 } })
            yield callEnd(72)
            yield streamEvent({ type: 'message_start', message: { id: 'sub', usage: { input_tokens: 999, output_tokens: 1 } } }, 'toolu_sub')
            yield callStart({ input_tokens: 2, output_tokens: 16, cache_read_input_tokens: 200, cache_creation_input_tokens: 10 })
            yield callEnd(30)
            throw new Error('Claude Code process terminated by signal SIGKILL')
        },
        interrupt: async () => {},
        close: () => {},
    }),
}))

const { createClaudeCode } = await import('ai-sdk-provider-claude-code')

describe('the usage a Claude Code turn reports as it goes', () => {
    it('sends the sum of its model calls after each of them, the real output included, before the turn fails', async () => {
        const model = createClaudeCode({ defaultSettings: { streamingInput: 'always' } }).languageModel('sonnet')
        const { stream } = await model.doStream({ prompt: [{ role: 'user', content: [{ type: 'text', text: 'go' }] }] })
        const parts: Array<{ type: string; rawValue?: unknown }> = []
        for await (const part of stream as unknown as AsyncIterable<{ type: string; rawValue?: unknown }>) parts.push(part)

        const usages = parts.filter(part => part.type === 'raw').map(part => (part.rawValue as { rerunTurnUsage: { inputTokens: unknown; outputTokens: { total: number }; raw: unknown } }).rerunTurnUsage)
        expect(usages.map(usage => usage.outputTokens.total)).toEqual([16, 72, 88, 102])
        expect(usages.at(-1)).toMatchObject({
            inputTokens: { total: 364, noCache: 4, cacheRead: 300, cacheWrite: 60 },
            outputTokens: { total: 102 },
            raw: { cache_creation: { ephemeral_5m_input_tokens: 50, ephemeral_1h_input_tokens: 0 } },
        })
        expect(parts.at(-1)?.type).toBe('error')
    })
})
