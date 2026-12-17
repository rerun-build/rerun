import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { LoadedAgent } from './types.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-azure-'))
// A developer routing their own SDK calls through a gateway has these set: an Azure resource must not follow.
process.env.ANTHROPIC_BASE_URL = 'https://gateway.example.com/anthropic'
process.env.OPENAI_BASE_URL = 'https://gateway.example.com/openai'

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { generateText, streamText, tool } = await import('ai')
const { z } = await import('zod')
const { RUN_ERROR_CODES, agentConfigSchema, classifyChatError, connectionConfigSchema } = await import('@rerun/contracts')
const { modelFor, resolveModel } = await import('./providers.js')
const { behaviourOf, modelSeesImages } = await import('./opencode.js')
const { effortProviderOptions, reasoningProviderOptions } = await import('./reasoning.js')
const { azureVisionModel, noteAzureDeployments } = await import('./azure.js')
const { runContextWindow } = await import('../runtime/compaction/compact.js')
const { classifyProviderError } = await import('../runtime/provider-errors.js')
const { forgetCredentialRejected, isCredentialRejected } = await import('../connections/credential-rejections.js')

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

function connectionOf(models = Object.keys(DEPLOYMENTS), env: Record<string, string> = { AZURE_API_KEY: 'az-key' }, baseUrl = HOST) {
    const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl, models, azure: { deployments: DEPLOYMENTS }, createdAt: '2026-12-17T00:00:00.000Z' })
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
    } as unknown as LoadedAgent
}

const realFetch = globalThis.fetch
let fetchMock: ReturnType<typeof vi.fn>

function streamWith(body: string) {
    fetchMock.mockImplementation(async () => new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
}

type SentBody = { model?: string; store?: boolean; max_tokens?: number; reasoning?: { effort?: string }; tools?: { name?: string }[] }

function sent(call = 0): { url: string; headers: Headers; body: SentBody } {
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

    it("sends Claude to the resource's Foundry host when the connection keeps its Azure OpenAI one", async () => {
        streamWith(fixture('messages-console.sse'))
        await run(resolveModel(agentOn('prod-claude', connectionOf(undefined, undefined, 'https://acme-foundry.openai.azure.com'))).model)
        expect(sent().url).toBe(`${HOST}/anthropic/v1/messages`)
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

    it('asks no adaptive thinking of a Claude 4.5 deployment named by hand', () => {
        noteAzureDeployments(connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: ['team-claude'], azure: { deployments: { 'team-claude': { format: 'anthropic', model: 'claude-sonnet-4-5' } } }, createdAt: '2026-12-17T00:00:00.000Z' }))
        expect(reasoningProviderOptions('azure', 'team-claude')).toBeUndefined()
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

// Azure's own bodies, as measured on a Foundry resource (17/12/2026).
const AZURE_BODIES = {
    keyRefused: { status: 401, body: { error: { code: '401', message: 'Access denied due to invalid subscription key or wrong API endpoint. Make sure to provide a valid key for an active subscription and use a correct regional API endpoint for your resource.' } } },
    openaiMissing: { status: 404, body: { error: { type: 'invalid_request_error', code: 'DeploymentNotFound', message: 'The API deployment for this resource does not exist. If you created the deployment within the last 5 minutes, please wait a moment and try again.' } } },
    anthropicMissing: { status: 404, body: { error: { type: 'not_found_error', code: 'DeploymentNotFound', message: 'The API deployment prod-claude does not exist.' } } },
    filtered: { status: 400, body: { error: { code: 'content_filter', message: "The response was filtered due to the prompt triggering Azure OpenAI's content management policy.", status: 400 } } },
    rateLimited: { status: 429, body: { error: { message: 'Your requests to gpt-5.4-mini for gpt-5.4-mini in swedencentral have exceeded request rate limit.', type: 'too_many_requests', code: 'rate_limit_exceeded' } } },
}

function answerWith({ status, body }: { status: number; body: object }, headers: Record<string, string> = {}) {
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } })
}

async function refusalOf(deployment: string): Promise<unknown> {
    try {
        await generateText({ model: resolveModel(agentOn(deployment)).model, prompt: 'hello', maxRetries: 0 })
    } catch (error) {
        return error
    }
    throw new Error('the call did not fail')
}

describe('Azure refusals, in the words the chat reads', () => {
    afterEach(() => forgetCredentialRejected('az-cnx'))

    it('reads a key Azure turns away as a connection to sign in again, and marks it', async () => {
        fetchMock.mockImplementation(async () => answerWith(AZURE_BODIES.keyRefused))
        const error = await refusalOf('gpt-5.4-mini')
        expect(String((error as Error).message)).toContain('Azure refused the key of this resource: Access denied')
        expect(classifyProviderError('azure', error)).toBe(RUN_ERROR_CODES.unauthorized)
        expect(classifyChatError(String((error as Error).message))).toBe('unauthorized')
        expect(isCredentialRejected('az-cnx')).toBe(true)
    })

    it.each([
        ['an OpenAI', 'gpt-5.4-mini', AZURE_BODIES.openaiMissing],
        ['a Claude', 'prod-claude', AZURE_BODIES.anthropicMissing],
    ])('names %s deployment that is gone, as a model to switch', async (_, deployment, answer) => {
        fetchMock.mockImplementation(async () => answerWith(answer))
        const error = await refusalOf(deployment)
        expect(String((error as Error).message)).toContain(`Azure resource has no deployment \`${deployment}\``)
        expect(classifyProviderError('azure', error)).toBe(RUN_ERROR_CODES.modelNotInPlan)
    })

    it('quotes the content filter as a refusal another try meets again', async () => {
        fetchMock.mockImplementation(async () => answerWith(AZURE_BODIES.filtered))
        const error = await refusalOf('grok-4.6')
        expect(String((error as Error).message)).toContain("Provider returned error: The response was filtered due to the prompt triggering Azure OpenAI's content management policy.")
        expect(classifyProviderError('azure', error)).toBe(RUN_ERROR_CODES.refused)
        expect(classifyChatError(String((error as Error).message))).toBe('provider_error')
    })

    it("waits out a deployment's rate limit for as long as Azure asks, then runs", async () => {
        fetchMock.mockImplementationOnce(async () => answerWith(AZURE_BODIES.rateLimited, { 'retry-after-ms': '20' }))
        fetchMock.mockImplementationOnce(async () => new Response(fixture('chat-go.sse'), { status: 200, headers: { 'Content-Type': 'text/event-stream' } }))
        await run(resolveModel(agentOn('grok-4.6')).model)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })
})
