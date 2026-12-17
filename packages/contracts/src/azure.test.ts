import { describe, expect, it } from 'vitest'
import { azureAnthropicHost, azureDeploymentFormat, azureDeploymentNames, azureEndpointOf, azureFormatOf, azureModelOf } from './azure.js'
import { createAiConnectionInputSchema } from './connection.js'
import { reasoningEffortsOf } from './reasoning-effort.js'

describe('azureEndpointOf', () => {
    it.each([
        ['https://acme-foundry.services.ai.azure.com/', 'https://acme-foundry.services.ai.azure.com'],
        ['https://acme-foundry.openai.azure.com/openai/v1', 'https://acme-foundry.openai.azure.com'],
        ['https://ACME-Foundry.cognitiveservices.azure.com', 'https://acme-foundry.cognitiveservices.azure.com'],
        [' https://acme.services.ai.azure.com/anthropic/v1/messages ', 'https://acme.services.ai.azure.com'],
        ['https://acme.openai.azure.us/openai/v1', 'https://acme.openai.azure.us'],
    ])('keeps the resource of %s', (input, endpoint) => {
        expect(azureEndpointOf(input)).toBe(endpoint)
    })

    it.each(['http://acme.openai.azure.com', 'https://api.openai.com/v1', 'https://evil.com/acme.openai.azure.com', 'https://acme.openai.azure.com.evil.com', 'not a url'])('refuses %s', input => {
        expect(azureEndpointOf(input)).toBeNull()
    })
})

describe('azureAnthropicHost', () => {
    it.each([
        ['https://acme.openai.azure.com', 'https://acme.services.ai.azure.com'],
        ['https://acme.cognitiveservices.azure.com', 'https://acme.services.ai.azure.com'],
        ['https://acme.services.ai.azure.com', 'https://acme.services.ai.azure.com'],
        ['https://acme.openai.azure.us', 'https://acme.openai.azure.us'],
        ['http://127.0.0.1:4611', 'http://127.0.0.1:4611'],
    ])('sends Anthropic requests of %s to %s', (endpoint, host) => {
        expect(azureAnthropicHost(endpoint)).toBe(host)
    })
})

describe('deployment formats', () => {
    it('reads the format Azure gives a model', () => {
        expect(azureFormatOf('OpenAI')).toBe('openai')
        expect(azureFormatOf('Anthropic')).toBe('anthropic')
        expect(azureFormatOf('xAI')).toBe('chat')
        expect(azureFormatOf(undefined)).toBe('chat')
    })

    it('prefers what the connection recorded over the name', () => {
        const deployments = { prod: { format: 'anthropic' as const, model: 'claude-sonnet-5-5' } }
        expect(azureDeploymentFormat(deployments, 'prod')).toBe('anthropic')
        expect(azureModelOf(deployments, 'prod')).toBe('claude-sonnet-5-5')
        expect(azureModelOf(deployments, 'gpt-5.4-mini')).toBe('gpt-5.4-mini')
    })

    it('guesses from a name nobody recorded', () => {
        expect(azureDeploymentFormat({}, 'claude-opus-5-5')).toBe('anthropic')
        expect(azureDeploymentFormat({}, 'gpt-5.4-mini')).toBe('openai')
        expect(azureDeploymentFormat({}, 'grok-4.6')).toBe('chat')
    })
})

describe('azureDeploymentNames', () => {
    it('reads one name per comma, space or line, once each', () => {
        expect(azureDeploymentNames(' gpt-5.4-mini, grok-4.6\nprod-claude  gpt-5.4-mini ')).toEqual(['gpt-5.4-mini', 'grok-4.6', 'prod-claude'])
        expect(azureDeploymentNames(' , ')).toEqual([])
    })
})

describe('azure efforts', () => {
    it('follows the model a deployment is named after', () => {
        expect(reasoningEffortsOf('azure', 'gpt-5.4-mini')).toEqual(['low', 'medium', 'high'])
        expect(reasoningEffortsOf('azure', 'gpt-6.2-sol')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
        expect(reasoningEffortsOf('azure', 'claude-sonnet-5-5')).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
        expect(reasoningEffortsOf('azure', 'gpt-4.1')).toEqual([])
        expect(reasoningEffortsOf('azure', 'grok-4.6')).toEqual([])
        expect(reasoningEffortsOf('azure', 'my-prod-model')).toEqual([])
    })
})

describe('adding an azure connection', () => {
    const base = { provider: 'azure' as const, apiKey: 'k', baseUrl: 'https://acme.services.ai.azure.com', models: ['gpt-5.4-mini'] }

    it('takes the address, the key and the deployments', () => {
        expect(createAiConnectionInputSchema.safeParse(base).success).toBe(true)
    })

    it.each([
        ['apiKey', { ...base, apiKey: undefined }],
        ['baseUrl', { ...base, baseUrl: undefined }],
        ['models', { ...base, models: [] }],
    ])('refuses one without %s', (path, input) => {
        const parsed = createAiConnectionInputSchema.safeParse(input)
        expect(parsed.success).toBe(false)
        expect(parsed.error?.issues[0]?.path).toEqual([path])
    })
})
