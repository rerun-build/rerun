import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-custom-effort-'))

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { streamText } = await import('ai')
const { agentConfigSchema, connectionConfigSchema } = await import('@rerun/contracts')
const { resolveModel } = await import('./providers.js')
const { effortProviderOptions } = await import('./reasoning.js')

type LoadedAgent = import('./types.js').LoadedAgent
type ReasoningEffort = import('@rerun/contracts').ReasoningEffort

// MiniMax thinks at `max` when a request names no effort (RER-1127).
const MINIMAX = 'https://api.minimax.io/v1'
const MODEL = 'MiniMax-M4'

function agentOn(wire?: 'responses'): LoadedAgent {
    const config = connectionConfigSchema.parse({ name: 'minimax', provider: 'custom', createdAt: new Date().toISOString(), baseUrl: MINIMAX, ...(wire ? { wire } : {}) })
    return {
        id: 'agent-custom',
        config: agentConfigSchema.parse({ name: 'p', provider: 'custom', model: MODEL }),
        soul: '',
        install: '',
        env: {},
        resolved: { connection: { id: 'custom-cnx', config, env: { CUSTOM_API_KEY: 'mm-key' } }, provider: 'custom', model: MODEL },
    } as unknown as LoadedAgent
}

function chatStream(): Response {
    const chunk = (body: Record<string, unknown>) => `data: ${JSON.stringify({ id: 'c1', object: 'chat.completion.chunk', created: 1, model: MODEL, ...body })}\n\n`
    const sse = [chunk({ choices: [{ index: 0, delta: { role: 'assistant', content: 'hi' }, finish_reason: null }] }), chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }), 'data: [DONE]\n\n'].join('')
    return new Response(sse, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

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

const realFetch = globalThis.fetch
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
    fetchMock = vi.fn()
    globalThis.fetch = fetchMock as unknown as typeof fetch
})

afterEach(() => {
    globalThis.fetch = realFetch
})

async function bodySent(agent: LoadedAgent, effort: ReasoningEffort | null): Promise<Record<string, unknown>> {
    const result = streamText({ model: resolveModel(agent).model, system: 'be useful', prompt: 'hello', providerOptions: effortProviderOptions('custom', effort), maxRetries: 0 })
    await result.consumeStream()
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    return JSON.parse(String(init.body)) as Record<string, unknown>
}

describe('the reasoning effort of a custom endpoint', () => {
    it('goes as `reasoning_effort` over chat, the system prompt still a system message', async () => {
        fetchMock.mockResolvedValueOnce(chatStream())
        const body = await bodySent(agentOn(), 'low')
        expect(body.reasoning_effort).toBe('low')
        expect((body.messages as { role: string }[])[0]?.role).toBe('system')
    })

    it('leaves the chat request as it was on Default', async () => {
        fetchMock.mockResolvedValueOnce(chatStream())
        const body = await bodySent(agentOn(), null)
        expect(body).not.toHaveProperty('reasoning_effort')
        expect((body.messages as { role: string }[])[0]?.role).toBe('system')
    })

    it('goes as `reasoning.effort` over the Responses API', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const body = await bodySent(agentOn('responses'), 'medium')
        expect(body.reasoning).toMatchObject({ effort: 'medium' })
    })

    it('adds no reasoning to a Responses request on Default', async () => {
        fetchMock.mockResolvedValueOnce(responsesAnswer())
        const body = await bodySent(agentOn('responses'), null)
        expect(body).not.toHaveProperty('reasoning')
    })
})
