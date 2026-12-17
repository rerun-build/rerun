import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-azure-'))
// A developer routing their own SDK calls through a gateway has these set: an Azure resource must not follow.
process.env.ANTHROPIC_BASE_URL = 'https://gateway.example.com/anthropic'
process.env.OPENAI_BASE_URL = 'https://gateway.example.com/openai'

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { streamText, tool } = await import('ai')
const { z } = await import('zod')
const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { modelFor, resolveModel } = await import('./providers.js')
const { behaviourOf, modelSeesImages } = await import('./opencode.js')
const { effortProviderOptions, reasoningProviderOptions } = await import('./reasoning.js')
const { azureVisionModel, noteAzureDeployments } = await import('./azure.js')
const { runContextWindow } = await import('../runtime/compaction/compact.js')

type AzureDeployment = import('@rerun/contracts').AzureDeployment

const FIXTURES = resolve(import.meta.dirname, '__fixtures__/opencode')
const fixture = (name: string) => readFileSync(resolve(FIXTURES, name), 'utf8')

const HOST = 'https://acme-foundry.services.ai.azure.com'
const DEPLOYMENTS: Record<string, AzureDeployment> = {
    'gpt-5.4-mini': { format: 'openai', model: 'gpt-5.4-mini', requestsPerMinute: 200, tokensPerMinute: 200_000 },
    'prod-claude': { format: 'anthropic', model: 'claude-sonnet-5-5' },
    'grok-4.6': { format: 'chat', model: 'grok-4.6' },
    'deepseek-v4-pro': { format: 'chat', model: 'deepseek-v4-pro' },
}

function connectionOf(models = Object.keys(DEPLOYMENTS), env: Record<string, string> = { AZURE_API_KEY: 'az-key' }) {
    const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models, azure: { deployments: DEPLOYMENTS }, createdAt: '2026-12-17T00:00:00.000Z' })
    return { id: 'az-cnx', config, env }
}

function agentOn(model: string, connection: ReturnType<typeof connectionOf> | null = connectionOf()) {
    return {
        id: 'agent-az',
        config: agentConfigSchema.parse({ name: 'p', provider: 'azure', model }),
        soul: '',
        install: '',
        env: {},
        resolved: { connection, provider: 'azure' as const, model },
    } as any
}

const realFetch = globalThis.fetch
let fetchMock: ReturnType<typeof vi.fn>

function streamWith(body: string) {
    fetchMock.mockImplementation(async () => new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
}

function sent(call = 0): { url: string; headers: Headers; body: Record<string, any> } {
    const [url, init] = fetchMock.mock.calls[call] as [string | URL, RequestInit]
    return { url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) }
}

async function run(model: Parameters<typeof streamText>[0]['model'], extra: Partial<Parameters<typeof streamText>[0]> = {}) {
    const result = streamText({ model, prompt: 'hello', maxRetries: 0, ...extra } as Parameters<typeof streamText>[0])
    return { text: await result.text }
}

beforeEach(() => {
    fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
    globalThis.fetch = realFetch
})

describe('resolveModel on Azure, one format per deployment', () => {
    it('speaks Responses to an OpenAI deployment on the resource, the key as a bearer, the effort forced through', async () => {
        streamWith(fixture('responses-go.sse'))
        const lookup = tool({ description: 'look up', inputSchema: z.object({ q: z.string() }), execute: async () => 'found' })

        const result = await run(resolveModel(agentOn('gpt-5.4-mini'), undefined, { lookup }).model, { tools: { lookup }, providerOptions: effortProviderOptions('azure', 'low', 'gpt-5.4-mini') })

        const request = sent()
        expect(request.url).toBe(`${HOST}/openai/v1/responses`)
        expect(request.headers.get('authorization')).toBe('Bearer az-key')
        expect(request.body.model).toBe('gpt-5.4-mini')
        expect(request.body.store).toBe(false)
        expect(request.body.reasoning?.effort).toBe('low')
        expect(request.body.tools?.[0]?.name).toBe('lookup')
        expect(result.text).not.toBe('')
    })

    it('speaks Anthropic Messages to a Claude deployment, whatever its name, the key as x-api-key', async () => {
        streamWith(fixture('messages-console.sse'))

        const result = await run(resolveModel(agentOn('prod-claude')).model, { providerOptions: effortProviderOptions('azure', 'high', 'prod-claude') })

        const request = sent()
        expect(request.url).toBe(`${HOST}/anthropic/v1/messages`)
        expect(request.headers.get('x-api-key')).toBe('az-key')
        expect(request.headers.get('authorization')).toBeNull()
        expect(request.body.model).toBe('prod-claude')
        expect(request.body.max_tokens).toBe(32_000)
        expect(result.text).not.toBe('')
    })

    it('speaks chat completions to the other deployments', async () => {
        streamWith(fixture('chat-go.sse'))

        await run(resolveModel(agentOn('grok-4.6')).model)

        const request = sent()
        expect(request.url).toBe(`${HOST}/openai/v1/chat/completions`)
        expect(request.headers.get('authorization')).toBe('Bearer az-key')
        expect(request.body.model).toBe('grok-4.6')
    })

    it('uses the same model for a one-shot call', async () => {
        streamWith(fixture('messages-console.sse'))
        await run(modelFor(agentOn('prod-claude')))
        expect(sent().url).toBe(`${HOST}/anthropic/v1/messages`)
    })

    it('refuses to build without a key or an address', () => {
        expect(() => resolveModel(agentOn('gpt-5.4-mini', connectionOf(undefined, {})))).toThrow(/has no key/)
        const noAddress = connectionOf()
        noAddress.config.baseUrl = ''
        expect(() => resolveModel(agentOn('gpt-5.4-mini', noAddress))).toThrow(/has no address/)
    })
})

describe('what a deployment behaves like', () => {
    it('follows the format recorded for its name, read off the connections on load', () => {
        noteAzureDeployments(connectionOf().config)
        expect(behaviourOf('azure', 'prod-claude')).toBe('anthropic')
        expect(behaviourOf('azure', 'gpt-5.4-mini')).toBe('openai')
        expect(behaviourOf('azure', 'deepseek-v4-pro')).toBe('openrouter')
        expect(reasoningProviderOptions('azure', 'prod-claude')).toEqual({ anthropic: { thinking: { type: 'adaptive', display: 'summarized' } } })
        expect(effortProviderOptions('azure', 'medium', 'deepseek-v4-pro')).toEqual({ openai: { reasoningEffort: 'medium' } })
        expect(effortProviderOptions('azure', 'max', 'prod-claude')).toEqual({ anthropic: { effort: 'max' } })
    })

    it('sees images on GPT, Claude and Grok, and lends a deployment that does to one that does not', () => {
        const connection = connectionOf()
        expect(modelSeesImages('azure', 'gpt-5.4-mini', connection)).toBe(true)
        expect(modelSeesImages('azure', 'prod-claude', connection)).toBe(true)
        expect(modelSeesImages('azure', 'grok-4.6', connection)).toBe(true)
        expect(modelSeesImages('azure', 'deepseek-v4-pro', connection)).toBe(false)
        expect(azureVisionModel(connectionOf(['deepseek-v4-pro', 'gpt-5.4-mini']))).toBe('gpt-5.4-mini')
        expect(azureVisionModel(connectionOf(['deepseek-v4-pro']))).toBeNull()
    })

    it('compacts against the window of the model a deployment serves', () => {
        const connection = connectionOf()
        expect(runContextWindow('prod-claude', 'azure', connection)).toBe(1_000_000)
        expect(runContextWindow('gpt-5.4-mini', 'azure', connection)).toBe(400_000)
        expect(runContextWindow('my-own-name', 'azure', connection)).toBe(128_000)
    })
})
