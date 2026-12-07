import { describe, expect, it, vi } from 'vitest'
import type { createClaudeCode as CreateClaudeCode } from 'ai-sdk-provider-claude-code'

// `@ai-sdk/provider` is a dependency of the SDK, not of the engine: its types are read off the model.
type LanguageModelV3Prompt = Parameters<ReturnType<ReturnType<typeof CreateClaudeCode>['languageModel']>['doGenerate']>[0]['prompt']

// The SDK is a dependency of the provider, not of the engine: it is reached from the provider's folder.
const { prompts, sdkPath } = vi.hoisted(() => {
    const { createRequire } = process.getBuiltinModule('node:module')
    const provider = createRequire(import.meta.url).resolve('ai-sdk-provider-claude-code')
    return { prompts: [] as unknown[], sdkPath: createRequire(provider).resolve('@anthropic-ai/claude-agent-sdk') }
})

// The CLI is never started: the first message the provider streams to it is all this reads.
vi.mock(sdkPath, () => ({
    query: ({ prompt }: { prompt: AsyncIterable<unknown> }) => {
        const iterator = prompt[Symbol.asyncIterator]()
        return {
            async *[Symbol.asyncIterator]() {
                prompts.push((await iterator.next()).value)
                throw new Error('no CLI in this test')
            },
            interrupt: async () => {},
            close: () => {},
        }
    },
}))

const { createClaudeCode } = await import('ai-sdk-provider-claude-code')

async function blocksSent(prompt: LanguageModelV3Prompt): Promise<string[]> {
    const model = createClaudeCode({ defaultSettings: { streamingInput: 'always' } }).languageModel('sonnet')
    await Promise.resolve(model.doGenerate({ prompt })).catch(() => undefined)
    const message = prompts.at(-1) as { message: { content: Array<{ type: string; text?: string }> } }
    return message.message.content.filter(part => part.type === 'text').map(part => part.text ?? '')
}

const human = (text: string) => ({ role: 'user' as const, content: [{ type: 'text' as const, text }] })
const assistant = (text: string) => ({ role: 'assistant' as const, content: [{ type: 'text' as const, text }] })
const call = (id: string) => ({ role: 'assistant' as const, content: [{ type: 'tool-call' as const, toolCallId: id, toolName: 'web_fetch', input: { url: 'https://example.com' } }] })
const result = (id: string) => ({ role: 'tool' as const, content: [{ type: 'tool-result' as const, toolCallId: id, toolName: 'web_fetch', output: { type: 'text' as const, value: 'page' } }] })

describe('the history the Claude CLI is sent', () => {
    // The CLI caches the prompt up to its last block: the next turn reads it back only if it opens on
    // the very same blocks. Folded into a single string, every turn was written to the cache again.
    it('sends what the person wrote and what the model answered as blocks of their own, the next turn opening on the same ones', async () => {
        const first = await blocksSent([human('read the page'), call('c1'), result('c1'), assistant('done'), human('and now?')])
        expect(first).toHaveLength(3)
        expect(first[0]).toContain('Human: read the page')
        expect(first[1]).toContain('Tool Result (web_fetch): page')
        expect(first[1]).toContain('Assistant: done')
        expect(first[2]).toContain('Human: and now?')

        const next = await blocksSent([human('read the page'), call('c1'), result('c1'), assistant('done'), human('and now?'), assistant('here'), human('thanks')])
        expect(next.slice(0, first.length)).toEqual(first)
        expect(next).toHaveLength(5)
    })
})
