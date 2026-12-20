import { describe, expect, it } from 'vitest'
import { azureDeploymentFormat, azureDeploymentNames, azureEndpointOf, azureFoundryHost, azureModelOf, azureSeesImages, isSameAzureResource, type AzureConfig } from './azure.js'
import { classifyChatError } from './chat-error.js'
import { describeSubscriptionLimit } from './chat-error-copy.js'
import { reasoningEffortsOf } from './reasoning-effort.js'

const config = (deployments: AzureConfig['deployments']): AzureConfig => ({ deployments, unavailable: [] })

describe('azureEndpointOf', () => {
    it('keeps the host of any address the portal gives, without its path', () => {
        expect(azureEndpointOf('https://acme.openai.azure.com/openai/v1/')).toBe('https://acme.openai.azure.com')
        expect(azureEndpointOf(' https://Acme.services.ai.azure.com/api/projects/p ')).toBe('https://acme.services.ai.azure.com')
        expect(azureEndpointOf('https://acme.cognitiveservices.azure.com')).toBe('https://acme.cognitiveservices.azure.com')
        expect(azureEndpointOf('https://acme.openai.azure.us')).toBe('https://acme.openai.azure.us')
    })

    it('refuses what is not an Azure resource', () => {
        expect(azureEndpointOf('http://acme.openai.azure.com')).toBeNull()
        expect(azureEndpointOf('https://api.openai.com/v1')).toBeNull()
        expect(azureEndpointOf('https://acme.openai.azure.com.evil.io')).toBeNull()
        expect(azureEndpointOf('not a url')).toBeNull()
    })
})

describe('azureFoundryHost', () => {
    it('serves Anthropic from the Foundry host of the resource, whichever host was kept', () => {
        expect(azureFoundryHost('https://acme.openai.azure.com')).toBe('https://acme.services.ai.azure.com')
        expect(azureFoundryHost('https://acme.cognitiveservices.azure.com')).toBe('https://acme.services.ai.azure.com')
        expect(azureFoundryHost('http://127.0.0.1:4010/')).toBe('http://127.0.0.1:4010')
        expect(isSameAzureResource('https://acme.openai.azure.com', 'https://acme.services.ai.azure.com')).toBe(true)
    })
})

describe('deployments', () => {
    it('reads the format the connection recorded, else the name Rerun gave it', () => {
        const recorded = config({ writer: { format: 'anthropic', model: 'claude-sonnet-5-5' } })
        expect(azureDeploymentFormat(recorded, 'writer')).toBe('anthropic')
        expect(azureModelOf(recorded, 'writer')).toBe('claude-sonnet-5-5')
        expect(azureDeploymentFormat(undefined, 'gpt-5.4-mini')).toBe('openai')
        expect(azureDeploymentFormat(undefined, 'claude-opus-5-5')).toBe('anthropic')
        expect(azureDeploymentFormat(undefined, 'grok-4.6')).toBe('chat')
    })

    it('sees images on OpenAI, Claude and Grok only', () => {
        expect(azureSeesImages(undefined, 'gpt-5.4-mini')).toBe(true)
        expect(azureSeesImages(undefined, 'grok-4.6')).toBe(true)
        expect(azureSeesImages(undefined, 'deepseek-v4-pro')).toBe(false)
    })

    it('splits the names typed by hand', () => {
        expect(azureDeploymentNames('gpt-5.4-mini, grok-4.6\n gpt-5.4-mini')).toEqual(['gpt-5.4-mini', 'grok-4.6'])
    })
})

describe('Azure refusals in the chat', () => {
    it('reads a refused key as signed out and a missing deployment as a model to switch', () => {
        expect(classifyChatError('Azure refused the key of this resource: Access denied due to invalid subscription key')).toBe('unauthorized')
        expect(describeSubscriptionLimit('Azure resource has no deployment `gpt-6.2-sol`')).toMatchObject({ plan: null, scope: 'not_in_plan' })
        expect(classifyChatError("Provider returned error: The response was filtered due to the prompt triggering Azure OpenAI's content management policy")).toBe('provider_error')
    })
})

describe('reasoningEffortsOf azure', () => {
    it('follows the model the deployment is named after', () => {
        expect(reasoningEffortsOf('azure', 'gpt-5.4-mini')).toEqual(['low', 'medium', 'high'])
        expect(reasoningEffortsOf('azure', 'gpt-6.2-sol')).toContain('max')
        expect(reasoningEffortsOf('azure', 'my-writer')).toEqual([])
    })
})
