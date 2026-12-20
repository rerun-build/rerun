import { afterEach, describe, expect, it, vi } from 'vitest'
import { generateText } from 'ai'
import { classifyChatError, connectionConfigSchema } from '@rerun/contracts'
import { azureAnthropicModel, azureBehaviour, azureTarget, azureVisionModel } from './azure.js'
import { forgetCredentialRejected, isCredentialRejected } from '../connections/credential-rejections.js'
import type { LoadedConnection } from '../connections/types.js'

vi.mock('./custom-endpoint-fetch.js', () => ({ customEndpointFetch: () => (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init) }))

const HOST = 'https://acme.openai.azure.com'

function connection(deployments: Record<string, { format: 'openai' | 'anthropic' | 'chat'; model?: string }> = {}): LoadedConnection {
    const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: Object.keys(deployments), azure: { deployments }, createdAt: '2026-12-18T00:00:00.000Z' })
    return { id: 'az', config, env: { AZURE_API_KEY: 'k' } }
}

const realFetch = globalThis.fetch
afterEach(() => {
    globalThis.fetch = realFetch
    forgetCredentialRejected('az')
})

describe('azureTarget', () => {
    it('speaks each deployment in the format the connection recorded', () => {
        const held = connection({ writer: { format: 'anthropic', model: 'claude-sonnet-5-5' }, fast: { format: 'openai', model: 'gpt-5.4-mini' } })
        expect(azureTarget(held, 'writer').format).toBe('anthropic')
        expect(azureTarget(held, 'fast').format).toBe('openai')
        expect(azureBehaviour(held.config.azure, 'writer')).toBe('anthropic')
        expect(azureBehaviour(held.config.azure, 'grok-4.6')).toBe('openrouter')
    })

    it('refuses a connection without a key in words the person can act on', () => {
        expect(() => azureTarget({ ...connection(), env: {} }, 'gpt-5.4-mini')).toThrow(/has no key/)
    })

    it('borrows the first deployment that sees for an image', () => {
        expect(azureVisionModel(connection({ 'deepseek-v4-pro': { format: 'chat' }, 'gpt-5.4-mini': { format: 'openai' } }))).toBe('gpt-5.4-mini')
    })
})

describe('Claude on Foundry', () => {
    it('sends the key as x-api-key to the Foundry host of the resource', async () => {
        const seen: { url: string; headers: Headers }[] = []
        globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
            seen.push({ url: String(input), headers: new Headers(init?.headers) })
            return Response.json({ id: 'msg', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: 'OK' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })
        }) as typeof fetch
        const held = connection({ writer: { format: 'anthropic' } })
        const { model } = azureAnthropicModel(azureTarget(held, 'writer'), 'writer')
        const { text } = await generateText({ model, prompt: 'Say OK' })
        expect(text).toBe('OK')
        expect(seen[0]?.url).toBe('https://acme.services.ai.azure.com/anthropic/v1/messages')
        expect(seen[0]?.headers.get('x-api-key')).toBe('k')
    })

    it('reads a refused key as signed out, and marks the connection', async () => {
        globalThis.fetch = (async () => Response.json({ error: { code: '401', message: 'Access denied due to invalid subscription key or wrong API endpoint.' } }, { status: 401 })) as typeof fetch
        const held = connection({ writer: { format: 'anthropic' } })
        const { model } = azureAnthropicModel(azureTarget(held, 'writer'), 'writer')
        const error = await generateText({ model, prompt: 'Say OK', maxRetries: 0 }).catch((e: Error) => e)
        expect(classifyChatError(String((error as Error).message))).toBe('unauthorized')
        expect(isCredentialRejected('az')).toBe(true)
    })

    it('names a deployment that is gone', async () => {
        globalThis.fetch = (async () => Response.json({ error: { code: 'DeploymentNotFound', message: 'The API deployment for this resource does not exist.' } }, { status: 404 })) as typeof fetch
        const held = connection({ writer: { format: 'anthropic' } })
        const { model } = azureAnthropicModel(azureTarget(held, 'writer'), 'writer')
        const error = await generateText({ model, prompt: 'Say OK', maxRetries: 0 }).catch((e: Error) => e)
        expect((error as Error).message).toContain('Azure resource has no deployment `writer`')
    })
})
