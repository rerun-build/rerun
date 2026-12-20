import { createAnthropic } from '@ai-sdk/anthropic'
import {
    AZURE_DEPLOYMENT_MISSING,
    AZURE_KEY_REFUSED,
    AZURE_REFUSAL,
    CONNECTION_TOKEN_KEY,
    azureDeploymentFormat,
    azureFoundryHost,
    azureSeesImages,
    trimBaseUrl,
    type AzureConfig,
    type AzureDeploymentFormat,
    type Provider,
} from '@rerun/contracts'
import type { LanguageModelMiddleware, wrapLanguageModel } from 'ai'
import { recordCredentialRejected } from '../connections/credential-rejections.js'
import type { LoadedConnection } from '../connections/types.js'
import { refusalMessageOf, refusalResponse } from '../lib/refusal-body.js'
import { customEndpointFetch } from './custom-endpoint-fetch.js'
import { maxOutputTokensMiddleware } from './max-output-tokens.js'

type LanguageModelV3 = Parameters<typeof wrapLanguageModel>[0]['model']

// A Microsoft Azure AI Foundry resource of the customer's: OpenAI's API at `/openai/v1` with the key as
// a bearer, Anthropic's at `/anthropic/v1` of its Foundry host with the key as `x-api-key`. Each
// deployment is spoken to in the format of the model it serves.

class AzureConnectionError extends Error {
    constructor(message: string) {
        super(message)
        this.name = 'AzureConnectionError'
    }
}

// Claude on Foundry writes up to 128k tokens; without a cap the SDK holds an id it does not know to 4,096.
const AZURE_CLAUDE_OUTPUT_TOKENS = 32_000

const BEHAVIOUR_OF_FORMAT: Record<AzureDeploymentFormat, Provider> = { anthropic: 'anthropic', openai: 'openai', chat: 'openrouter' }

// The provider a deployment behaves like, for caching, reasoning and screenshots: Anthropic for Claude,
// OpenAI for a model spoken to over Responses, the OpenAI chat format (OpenRouter's) for the rest.
export function azureBehaviour(config: AzureConfig | undefined, deployment: string): Provider {
    return BEHAVIOUR_OF_FORMAT[azureDeploymentFormat(config, deployment)]
}

// The deployment a `vision_analyze` call goes to when the run's own one cannot see: the first of the
// connection's that can.
export function azureVisionModel(connection: LoadedConnection | null): string | null {
    return (connection?.config.models ?? []).find(model => azureSeesImages(connection?.config.azure, model)) ?? null
}

export const NO_AZURE_VISION_MODEL = 'None of the deployments switched on for this Microsoft Azure connection can read images. Switch on a GPT or Claude deployment, or go on without the image.'

// What Azure answers names neither Azure nor what to do about it: the chat reads these sentences instead
// (`classifyChatError`). Measured on a Foundry resource (17/12/2026): a key turned away is a 401 "Access
// denied due to invalid subscription key", also once its owner switched keys off; a deployment that is
// gone a 404 `DeploymentNotFound` in both formats. The content filter and Claude's "Data retention
// required" are quoted as the refusal they are. A 429 never gets here: `customEndpointFetch` waits it out.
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
    if (!connection || !apiKey) throw new AzureConnectionError('This Microsoft Azure connection has no key. Add it again in AI providers.')
    const host = trimBaseUrl(connection.config.baseUrl ?? '')
    if (!host) throw new AzureConnectionError('This Microsoft Azure connection has no address. Add it again in AI providers.')
    return { apiKey, host, format: azureDeploymentFormat(connection.config.azure, deployment), fetch: azureFetch(connection, deployment) }
}

export function azureAnthropicModel({ apiKey, host, fetch }: AzureTarget, deployment: string): { model: LanguageModelV3; middleware: LanguageModelMiddleware[] } {
    return { model: createAnthropic({ apiKey, baseURL: `${azureFoundryHost(host)}/anthropic/v1`, fetch })(deployment), middleware: [maxOutputTokensMiddleware(AZURE_CLAUDE_OUTPUT_TOKENS)] }
}
