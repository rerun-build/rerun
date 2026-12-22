import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-responses-strict-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { jsonSchema, streamText, tool } = await import('ai')
const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { resolveModel } = await import('./providers.js')
const { mcpToolSet } = await import('../tools/mcp.js')

type LoadedAgent = import('./types.js').LoadedAgent
type ToolSet = import('ai').ToolSet

const MODEL = 'gpt-5.4-mini'

// Replient's `list_comments` in short: one required field, the rest are filters (RER-1611).
const listComments = {
    name: 'list_comments',
    description: 'List the comments of a brand',
    inputSchema: {
        type: 'object' as const,
        properties: {
            brand: { type: 'string' },
            status: { type: 'string', enum: ['open', 'all'] },
            read: { type: 'boolean' },
            sentiment: { type: 'string', enum: ['neutral', 'positive', 'negative'] },
            channelIds: { type: 'array', items: { type: 'string' } },
            limit: { type: 'integer' },
        },
        required: ['brand'],
    },
}

const mcpTools = (): ToolSet => mcpToolSet('replient', [listComments], async () => ({ content: [] }))

function agentOn(provider: 'openai' | 'custom' | 'azure' | 'openrouter', extra: Record<string, unknown> = {}, env: Record<string, string> = {}): LoadedAgent {
    const config = connectionConfigSchema.parse({ name: provider, provider, createdAt: '2026-12-22T00:00:00.000Z', ...extra })
    return {
        id: 'agent-strict',
        config: agentConfigSchema.parse({ name: 'p', provider, model: MODEL }),
        soul: '',
        install: '',
        env: {},
        resolved: { connection: { id: `${provider}-cnx`, config, env }, provider, model: MODEL },
    } as unknown as LoadedAgent
}

const openai = () => agentOn('openai', {}, { OPENAI_API_KEY: 'sk-test' })
const customOn = (wire: 'chat' | 'responses') => agentOn('custom', { baseUrl: 'https://llm.example.com/v1', wire }, { CUSTOM_API_KEY: 'k' })
const azure = () => agentOn('azure', { baseUrl: 'https://acme.openai.azure.com', models: [MODEL], azure: { deployments: { [MODEL]: { format: 'openai' } } } }, { AZURE_API_KEY: 'k' })
const openrouter = () => agentOn('openrouter', {}, { OPENROUTER_API_KEY: 'or-key' })

function responsesAnswer(): Response {
    const body = {
        id: 'resp_1',
        object: 'response',
        created_at: 1,
        model: MODEL,
        status: 'completed',
        incomplete_details: null,
        output: [{ type: 'message', id: 'msg_1', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: 'hi', annotations: [] }] }],
        usage: { input_tokens: 10, output_tokens: 5, total_tokens: 15 },
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

function chatStream(): Response {
    const chunk = (body: Record<string, unknown>) => `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: MODEL, ...body })}\n\n`
    const sse = [chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' }, finish_reason: null }] }), chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }), 'data: [DONE]\n\n'].join('')
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

const realFetch = globalThis.fetch
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
    fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
    globalThis.fetch = realFetch
})

type SentTool = { name?: string; strict?: boolean; parameters?: { required?: string[] }; function?: { name: string; strict?: boolean } }

async function requestSent(agent: LoadedAgent, tools: ToolSet): Promise<{ url: string; tools: SentTool[] }> {
    const result = streamText({ model: resolveModel(agent).model, prompt: 'List three unanswered comments of brand x', tools, maxRetries: 0 })
    await result.consumeStream()
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    return { url: String(url), tools: (JSON.parse(String(init.body)) as { tools: SentTool[] }).tools }
}

describe('tools sent over the Responses API', () => {
    it('opt out of strict mode on an OpenAI key, so the optional arguments stay optional', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const sent = await requestSent(openai(), mcpTools())
        expect(sent.url).toMatch(/\/responses$/)
        expect(sent.tools[0]).toMatchObject({ name: 'replient_list_comments', strict: false, parameters: { required: ['brand'] } })
    })

    it('opt out on a custom endpoint spoken to over Responses', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const sent = await requestSent(customOn('responses'), mcpTools())
        expect(sent.url).toMatch(/\/responses$/)
        expect(sent.tools[0]).toMatchObject({ strict: false })
    })

    it('opt out on an Azure OpenAI deployment', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const sent = await requestSent(azure(), mcpTools())
        expect(sent.url).toMatch(/\/responses/)
        expect(sent.tools[0]).toMatchObject({ strict: false })
    })

    it('keep a tool that asks for strict mode strict', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const strictTool = tool({ description: 'd', inputSchema: jsonSchema<{ a: string }>({ type: 'object', properties: { a: { type: 'string' } }, required: ['a'], additionalProperties: false }), strict: true, execute: async () => 'ok' })
        const sent = await requestSent(openai(), { pick: strictTool })
        expect(sent.tools[0]).toMatchObject({ name: 'pick', strict: true })
    })
})

describe('tools sent over chat completions', () => {
    it('carry no strict field on a custom endpoint', async () => {
        fetchMock.mockResolvedValueOnce(chatStream())
        const sent = await requestSent(customOn('chat'), mcpTools())
        expect(sent.url).toMatch(/\/chat\/completions$/)
        expect(sent.tools[0]?.function).not.toHaveProperty('strict')
    })

    it('carry no strict field on OpenRouter', async () => {
        fetchMock.mockResolvedValueOnce(chatStream())
        const sent = await requestSent(openrouter(), mcpTools())
        expect(sent.url).toMatch(/\/chat\/completions$/)
        expect(sent.tools[0]?.function).not.toHaveProperty('strict')
    })
})
