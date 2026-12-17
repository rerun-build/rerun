import { createAnthropic } from '@ai-sdk/anthropic'
import { AZURE_DEPLOYMENT_MISSING, AZURE_KEY_REFUSED, AZURE_REFUSAL, CONNECTION_TOKEN_KEY, azureAnthropicHost, azureDeploymentFormat, azureModelOf, trimBaseUrl, type AzureDeployment, type AzureDeploymentFormat, type ConnectionConfig, type Provider } from '@rerun/contracts'
import { recordCredentialRejected } from '../connections/credential-rejections.js'
import type { LoadedConnection } from '../connections/types.js'
import { refusalMessageOf, refusalResponse } from '../lib/refusal-body.js'
import { customEndpointFetch } from './custom-endpoint-fetch.js'
import { maxOutputTokensMiddleware } from './max-output-tokens.js'
import type { LanguageModelMiddleware, wrapLanguageModel } from 'ai'

type LanguageModelV3 = Parameters<typeof wrapLanguageModel>[0]['model']

// A Microsoft Azure AI Foundry resource of the customer's: one host serves OpenAI's API at
// `/openai/v1` and Anthropic's at `/anthropic/v1`, and each deployment is spoken to in the format of
// the model it serves. The key goes as a bearer to the first, as `x-api-key` to the second.

class AzureModelError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'AzureModelError'
    }
}

// Claude on Foundry writes up to 128k tokens; without a cap the SDK holds an id it does not know to 4,096.
const AZURE_CLAUDE_OUTPUT_TOKENS = 32_000

// What every loaded Azure connection recorded of its deployments, by name: the switches that read only
// a provider and a model (caching, reasoning, screenshots) need the format a name was probed with.
// Two connections naming a deployment alike are taken to serve the same model.
const recordedDeployments = new Map<string, AzureDeployment>()

export function noteAzureDeployments(config: ConnectionConfig): void {
    if (config.provider !== 'azure') return
    for (const [name, deployment] of Object.entries(config.azure?.deployments ?? {})) recordedDeployments.set(name, deployment)
}

function formatOf(deployment: string, connection?: LoadedConnection | null): AzureDeploymentFormat {
    const deployments = connection?.config.azure?.deployments
    if (deployments?.[deployment]) return azureDeploymentFormat(deployments, deployment)
    return azureDeploymentFormat(Object.fromEntries(recordedDeployments), deployment)
}

const BEHAVIOUR_OF_FORMAT: Record<AzureDeploymentFormat, Provider> = { anthropic: 'anthropic', openai: 'openai', chat: 'openrouter' }

// The provider a deployment behaves like: Anthropic for Claude, OpenAI for a model spoken to over
// Responses, the OpenAI chat format (OpenRouter's) for the rest.
export function azureBehaviour(deployment: string): Provider {
    return BEHAVIOUR_OF_FORMAT[formatOf(deployment)]
}

// The model a deployment serves, for the switches that read a model id (Claude's adaptive thinking):
// a deployment named by hand says nothing of it.
export function azureServedModel(deployment: string): string {
    return azureModelOf(Object.fromEntries(recordedDeployments), deployment)
}

// OpenAI's and Anthropic's models read images; of the rest Azure sells, Grok does and the others
// (DeepSeek, Mistral, Kimi, MAI) answer text only.
export function azureSeesImages(deployment: string, connection?: LoadedConnection | null): boolean {
    if (formatOf(deployment, connection) !== 'chat') return true
    return /^grok-/i.test(azureModelOf(connection?.config.azure?.deployments ?? Object.fromEntries(recordedDeployments), deployment))
}

// The deployment a `vision_analyze` call goes to when the run's own one cannot see: the first of the
// connection's that can.
export function azureVisionModel(connection: LoadedConnection | null): string | null {
    return (connection?.config.models ?? []).find(model => azureSeesImages(model, connection)) ?? null
}

export const NO_AZURE_VISION_MODEL = 'None of the deployments switched on for this Microsoft Azure connection can read images. Switch on a GPT or Claude deployment, or go on without the image.'

// What Azure answers names neither Azure nor what to do about it: the chat reads these sentences instead
// (`classifyChatError`). Measured on a Foundry resource: a key turned away is a 401 "Access denied due
// to invalid subscription key" (also once its owner switched keys off), a deployment that is gone a 404
// `DeploymentNotFound` in both formats. The content filter and Claude's "Data retention required" are
// quoted as the refusal they are, which another try meets again. A 429 never gets here: the fetch below
// waits for `retry-after-ms` first.
function rewrittenRefusal(status: number, text: string, connection: LoadedConnection, deployment: string): string | null {
    const reason = refusalMessageOf(text)
    if (status === 401) {
        recordCredentialRejected(connection.id)
        return `${AZURE_KEY_REFUSED}: ${reason}`
    }
    if (status === 404 && /DeploymentNotFound/.test(text)) return `${AZURE_DEPLOYMENT_MISSING} \`${deployment}\``
    if (status === 400 && AZURE_REFUSAL.test(text)) return `Provider returned error: ${reason}`
    return null
}

function azureFetch(connection: LoadedConnection, deployment: string, inner: typeof fetch = customEndpointFetch()): typeof fetch {
    return async (input, init) => {
        const response = await inner(input, init)
        if (response.ok) return response
        const text = await response.text()
        return refusalResponse(response, text, rewrittenRefusal(response.status, text, connection, deployment), 'azure')
    }
}

export type AzureTarget = { apiKey: string; host: string; format: AzureDeploymentFormat; fetch: typeof fetch }

export function azureTarget(connection: LoadedConnection | null, deployment: string): AzureTarget {
    const apiKey = connection?.env[CONNECTION_TOKEN_KEY.azure]
    if (!connection || !apiKey) throw new AzureModelError('This Microsoft Azure connection has no key. Add it again in AI providers.')
    const host = trimBaseUrl(connection.config.baseUrl ?? '')
    if (!host) throw new AzureModelError('This Microsoft Azure connection has no address. Add it again in AI providers.')
    return { apiKey, host, format: formatOf(deployment, connection), fetch: azureFetch(connection, deployment) }
}

export function azureAnthropicModel({ apiKey, host, fetch }: AzureTarget, deployment: string): { model: LanguageModelV3; middleware: LanguageModelMiddleware[] } {
    return { model: createAnthropic({ apiKey, baseURL: `${azureAnthropicHost(host)}/anthropic/v1`, fetch })(deployment), middleware: [maxOutputTokensMiddleware(AZURE_CLAUDE_OUTPUT_TOKENS)] }
}
