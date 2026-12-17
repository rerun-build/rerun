import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-custom-think-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { generateText, jsonSchema, streamText, tool } = await import('ai')
const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { resolveModel } = await import('./providers.js')

type LoadedAgent = import('./types.js').LoadedAgent

// MiniMax writes its thought into `content` between <think> tags unless the request asks for
// `reasoning_split` (RER-1320).
const MINIMAX = 'https://api.minimax.io/v1'

function agentOn(model: string): LoadedAgent {
    const config = connectionConfigSchema.parse({ name: 'minimax', provider: 'custom', createdAt: new Date().toISOString(), baseUrl: MINIMAX })
    return {
        id: 'agent-custom',
        config: agentConfigSchema.parse({ name: 'p', provider: 'custom', model }),
        soul: '',
        install: '',
        env: {},
        resolved: { connection: { id: 'custom-cnx', config, env: { CUSTOM_API_KEY: 'k' } }, provider: 'custom', model },
    } as unknown as LoadedAgent
}

function chatStream(deltas: Record<string, unknown>[], finishReason = 'stop'): Response {
    const chunk = (body: Record<string, unknown>) => `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: 'MiniMax-M3', ...body })}\n\n`
    const body = [
        ...deltas.map(delta => chunk({ choices: [{ index: 0, delta, finish_reason: null }] })),
        chunk({ choices: [{ index: 0, delta: {}, finish_reason: finishReason }] }),
        chunk({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 39, total_tokens: 49 } }),
        'data: [DONE]\n\n',
    ].join('')
    return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

function chatAnswer(content: string): Response {
    const body = {
        id: 'c1',
        object: 'chat.completion',
        created: 1,
        model: 'MiniMax-M3',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
        usage: { prompt_tokens: 10, completion_tokens: 39, total_tokens: 49 },
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const lookup = tool({ description: 'Look something up', inputSchema: jsonSchema<{ q: string }>({ type: 'object', properties: { q: { type: 'string' } }, required: ['q'] }) })

const realFetch = globalThis.fetch
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
    fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
    globalThis.fetch = realFetch
})

describe('the thought a custom endpoint writes between <think> tags is reasoning, not the answer', () => {
    it('over a stream, with the tags cut across chunks', async () => {
        fetchMock.mockResolvedValueOnce(chatStream([{ role: 'assistant', content: '<thi' }, { content: 'nk>The user' }, { content: ' greets.</th' }, { content: 'ink>\n\nHallo!' }]))
        const result = streamText({ model: resolveModel(agentOn('MiniMax-M3')).model, prompt: 'hi', maxRetries: 0 })
        expect(await result.reasoningText).toBe('The user greets.')
        expect(await result.text).toBe('Hallo!')
    })

    it.each([
        ['blank lines after the thought', '<think>I should look it up.</think>\n\n'],
        ['nothing after the thought', '<think>I should look it up.</think>'],
    ])('a step that only thinks before calling a tool leaves no text in the chat: %s', async (_case, content) => {
        fetchMock.mockResolvedValueOnce(chatStream([{ role: 'assistant', content }, { tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'lookup', arguments: '{"q":"x"}' } }] }], 'tool_calls'))
        const result = streamText({ model: resolveModel(agentOn('MiniMax-M3')).model, prompt: 'hi', tools: { lookup }, maxRetries: 0 })
        const chunks: string[] = []
        for await (const chunk of result.fullStream) chunks.push(chunk.type)
        expect(chunks.filter(type => type.startsWith('text-'))).toEqual([])
        const { messages } = await result.response
        const parts = messages.flatMap(message => (message.role === 'assistant' && Array.isArray(message.content) ? message.content : []))
        expect(parts.filter(part => part.type === 'reasoning').map(part => part.text)).toEqual(['I should look it up.'])
        expect(parts.filter(part => part.type === 'text')).toEqual([])
        expect(parts.some(part => part.type === 'tool-call')).toBe(true)
    })

    it('in a whole answer, as compaction and the curator read it', async () => {
        fetchMock.mockResolvedValueOnce(chatAnswer('<think>The user greets.</think>\n\nHallo!'))
        const result = await generateText({ model: resolveModel(agentOn('MiniMax-M3')).model, prompt: 'hi', maxRetries: 0 })
        expect(result.reasoningText).toBe('The user greets.')
        expect(result.text).toBe('Hallo!')
    })

    it('still reads reasoning_content, and leaves an answer without tags as it is', async () => {
        fetchMock.mockResolvedValueOnce(chatStream([{ role: 'assistant', content: '', reasoning_content: 'The user greets. ' }, { content: 'Hallo!' }]))
        const deepseek = streamText({ model: resolveModel(agentOn('DeepSeek-Flash')).model, prompt: 'hi', maxRetries: 0 })
        expect(await deepseek.reasoningText).toBe('The user greets. ')
        expect(await deepseek.text).toBe('Hallo!')

        fetchMock.mockResolvedValueOnce(chatStream([{ role: 'assistant', content: 'Hallo, ' }, { content: 'wie geht es?' }]))
        const plain = streamText({ model: resolveModel(agentOn('MiniMax-M3')).model, prompt: 'hi', maxRetries: 0 })
        expect(await plain.reasoningText).toBeUndefined()
        expect(await plain.text).toBe('Hallo, wie geht es?')
    })
})
