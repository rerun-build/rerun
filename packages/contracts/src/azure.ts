import { z } from 'zod'

// Microsoft Azure AI Foundry: the customer's own resource, paid on their Azure bill. A connection holds
// the resource's key and talks to its one host, `https://<resource>.services.ai.azure.com`, which serves
// both `/openai/v1` and `/anthropic/v1`. Its models are the resource's deployments, named freely by
// whoever created them: Rerun names the ones it creates after the model they serve.

// How a deployment is spoken to: Responses for OpenAI's models (Azure refuses tools to GPT-5.6 and
// later over chat completions), Anthropic Messages for Claude, chat completions for the rest (Grok,
// DeepSeek, Mistral, Kimi, MAI).
export const AZURE_DEPLOYMENT_FORMATS = ['openai', 'anthropic', 'chat'] as const
export const azureDeploymentFormatSchema = z.enum(AZURE_DEPLOYMENT_FORMATS)
export type AzureDeploymentFormat = z.infer<typeof azureDeploymentFormatSchema>

export const azureDeploymentSchema = z.object({
    format: azureDeploymentFormatSchema,
    // The model it serves, as Azure names it (`gpt-5.4-mini`, `claude-sonnet-5-5`), when known.
    model: z.string().optional(),
    // The limits Azure sets on this deployment, read when it was created or first probed.
    requestsPerMinute: z.number().int().nonnegative().optional(),
    tokensPerMinute: z.number().int().nonnegative().optional(),
})
export type AzureDeployment = z.infer<typeof azureDeploymentSchema>

// A model of Azure's catalogue the subscription had no quota for when the resource was set up: listed
// greyed out, with the link to ask Microsoft for some.
export const azureUnavailableModelSchema = z.object({ model: z.string(), reason: z.literal('quota') })
export type AzureUnavailableModel = z.infer<typeof azureUnavailableModelSchema>

// Where the resource lives, when Rerun set it up through the customer's Microsoft sign-in.
export const azureResourceSchema = z.object({
    subscriptionId: z.string(),
    resourceGroup: z.string(),
    account: z.string(),
    region: z.string(),
})
export type AzureResource = z.infer<typeof azureResourceSchema>

export const azureConfigSchema = z.object({
    deployments: z.record(z.string(), azureDeploymentSchema).default({}),
    unavailable: z.array(azureUnavailableModelSchema).default([]),
    resource: azureResourceSchema.optional(),
})
export type AzureConfig = z.infer<typeof azureConfigSchema>

export const AZURE_QUOTA_REQUEST_URL = 'https://aka.ms/oai/stuquotarequest'

// The hosts a resource answers on, in Azure's public cloud and its sovereign ones. A Foundry resource
// (`AIServices`) answers on all three of the public ones; a classic Azure OpenAI resource only on
// `openai.azure.com`, so the host pasted is the one kept.
const AZURE_RESOURCE_HOST = /^([a-z0-9][a-z0-9-]{0,62})\.(services\.ai\.azure\.com|openai\.azure\.com|cognitiveservices\.azure\.com)$/i
const AZURE_SOVEREIGN_HOST = /^[a-z0-9][a-z0-9-]{0,62}\.(?:openai|cognitiveservices|services\.ai)\.azure\.(?:us|cn)$/i

// The one address a connection keeps, from whatever the person pasted: the portal's "Azure OpenAI"
// endpoint, the "AI Foundry" one, the "Cognitive Services" one, with or without a path. Null for an
// address that is not an Azure resource.
export function azureEndpointOf(input: string): string | null {
    let url: URL
    try {
        url = new URL(input.trim())
    } catch {
        return null
    }
    if (url.protocol !== 'https:') return null
    const host = url.hostname.toLowerCase()
    return AZURE_RESOURCE_HOST.test(host) || AZURE_SOVEREIGN_HOST.test(host) ? `https://${host}` : null
}

// Where a resource serves Anthropic's API: only its Foundry host does, whichever of its hosts the
// connection keeps. Any other address (a sovereign cloud, a test server) is taken as it is.
export function azureAnthropicHost(endpoint: string): string {
    const resource = AZURE_RESOURCE_HOST.exec(new URL(endpoint).hostname.toLowerCase())?.[1]
    return resource ? `https://${resource}.services.ai.azure.com` : endpoint.replace(/\/+$/, '')
}

// Whichever of its hosts each address names (`.openai.azure.com`, `.services.ai.azure.com`).
export function isSameAzureResource(a: string, b: string): boolean {
    return azureAnthropicHost(a) === azureAnthropicHost(b)
}

// The format a deployment is spoken to in, from the `format` Azure gives its model.
export function azureFormatOf(modelFormat: string | null | undefined): AzureDeploymentFormat {
    if (modelFormat === 'OpenAI') return 'openai'
    if (modelFormat === 'Anthropic') return 'anthropic'
    return 'chat'
}

// The model behind a deployment name: what the connection recorded, else the name itself, which is
// the model's own when Rerun created the deployment.
export function azureModelOf(deployments: Record<string, AzureDeployment> | undefined, deployment: string): string {
    return deployments?.[deployment]?.model ?? deployment
}

export function azureDeploymentFormat(deployments: Record<string, AzureDeployment> | undefined, deployment: string): AzureDeploymentFormat {
    return deployments?.[deployment]?.format ?? (/^claude-/i.test(deployment) ? 'anthropic' : /^(?:gpt-|o\d)/i.test(deployment) ? 'openai' : 'chat')
}

// The names of the deployments a person typed, one per comma, space or line: the key alone cannot list them.
export function azureDeploymentNames(text: string): string[] {
    return [...new Set(text.split(/[\s,]+/).map(name => name.trim()).filter(Boolean))]
}
