import { describe, expect, it, vi } from 'vitest'
import { connectionConfigSchema, createConnectionSchema } from '@rerun/contracts'
import { probeAzureDeployment, withProbedAzureDeployments, withProbedAzurePatch } from './azure-deployments.js'

const HOST = 'https://acme-foundry.services.ai.azure.com'

// Azure's answers to the probe, as measured on a Foundry resource (17/12/2026).
const answers = {
    claude: () => new Response(JSON.stringify({ id: 'msg_1', type: 'message', role: 'assistant', content: [{ type: 'text', text: 'O' }], model: 'claude-sonnet-5-5' }), { status: 200 }),
    notClaude: () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', code: 'unknown_model', message: 'Unknown model: gpt-5.4-mini' } }), { status: 400 }),
    apiNotSupported: () => new Response(JSON.stringify({ error: { type: 'not_found_error', code: 'api_not_supported', message: 'Requested API is currently not supported' } }), { status: 404 }),
    missing: () => new Response(JSON.stringify({ error: { type: 'invalid_request_error', code: 'DeploymentNotFound', message: 'The API deployment for this resource does not exist.' } }), { status: 404 }),
    keyRefused: () => new Response(JSON.stringify({ error: { code: '401', message: 'Access denied due to invalid subscription key or wrong API endpoint.' } }), { status: 401 }),
    chat: (model: string, limits = { requests: '200', tokens: '200000' }) =>
        new Response(JSON.stringify({ model, choices: [{ message: { role: 'assistant', content: 'OK' } }] }), { status: 200, headers: { 'x-ratelimit-limit-requests': limits.requests, 'x-ratelimit-limit-tokens': limits.tokens } }),
}

function fetcherOf(anthropic: () => Response, chat?: () => Response) {
    return vi.fn(async (url: string | URL | Request) => (String(url).includes('/anthropic/') ? anthropic() : chat!())) as unknown as typeof fetch & ReturnType<typeof vi.fn>
}

describe('probeAzureDeployment', () => {
    it('knows a Claude deployment by the answer of the Anthropic route', async () => {
        const fetcher = fetcherOf(answers.claude)
        await expect(probeAzureDeployment(HOST, 'k', 'prod-claude', fetcher)).resolves.toEqual({ format: 'anthropic' })
        const [url, init] = fetcher.mock.calls[0] as [string, RequestInit]
        expect(url).toBe(`${HOST}/anthropic/v1/messages`)
        expect(new Headers(init.headers).get('x-api-key')).toBe('k')
    })

    it('reads an OpenAI model, its version dropped, and its limits off chat completions', async () => {
        await expect(probeAzureDeployment(HOST, 'k', 'my-gpt', fetcherOf(answers.notClaude, () => answers.chat('gpt-5.4-mini-2026-03-17')))).resolves.toEqual({ format: 'openai', model: 'gpt-5.4-mini', requestsPerMinute: 200, tokensPerMinute: 200_000 })
    })

    it('speaks chat to a model Azure sells that is neither OpenAI nor Anthropic', async () => {
        await expect(probeAzureDeployment(HOST, 'k', 'grok-4.6', fetcherOf(answers.apiNotSupported, () => answers.chat('grok-4.6', { requests: '50', tokens: '50000' })))).resolves.toEqual({ format: 'chat', model: 'grok-4.6', requestsPerMinute: 50, tokensPerMinute: 50_000 })
    })

    it('refuses a deployment the resource does not have, with Azure saying so', async () => {
        await expect(probeAzureDeployment(HOST, 'k', 'gpt-9', fetcherOf(answers.missing, answers.missing))).rejects.toThrow('Azure resource has no deployment `gpt-9`')
    })

    it('refuses a key Azure turns away before asking anything else', async () => {
        const fetcher = fetcherOf(answers.keyRefused)
        await expect(probeAzureDeployment(HOST, 'bad', 'gpt-5.4-mini', fetcher)).rejects.toThrow(/Azure refused the key of this resource: Access denied/)
        expect(fetcher).toHaveBeenCalledTimes(1)
    })
})

describe('a new Azure connection', () => {
    const input = (azure?: object) => createConnectionSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: ['gpt-5.4-mini', 'grok-4.6'], keys: { AZURE_API_KEY: 'k' }, ...(azure ? { azure } : {}) })

    it('asks each deployment typed by hand what it is', async () => {
        const fetcher = fetcherOf(answers.notClaude, () => answers.chat('gpt-5.4-mini-2026-03-17'))
        const probed = await withProbedAzureDeployments(input(), fetcher)
        expect(Object.keys(probed.azure?.deployments ?? {})).toEqual(['gpt-5.4-mini', 'grok-4.6'])
    })

    it('asks nothing of the deployments the hub created and described', async () => {
        const fetcher = fetcherOf(answers.claude)
        const described = input({ deployments: { 'gpt-5.4-mini': { format: 'openai' }, 'grok-4.6': { format: 'chat' } } })
        expect(await withProbedAzureDeployments(described, fetcher)).toBe(described)
        expect(fetcher).not.toHaveBeenCalled()
    })

    it('asks only a deployment added later, with the key the connection holds', async () => {
        const config = connectionConfigSchema.parse({ name: 'Microsoft Azure', provider: 'azure', baseUrl: HOST, models: ['gpt-5.4-mini'], azure: { deployments: { 'gpt-5.4-mini': { format: 'openai' } } }, createdAt: '2026-12-17T00:00:00.000Z' })
        const fetcher = fetcherOf(answers.claude)
        const patch = await withProbedAzurePatch({ id: 'az', config, env: { AZURE_API_KEY: 'held' } }, { models: ['gpt-5.4-mini', 'prod-claude'] }, fetcher)
        expect(patch.azure?.deployments).toEqual({ 'gpt-5.4-mini': { format: 'openai' }, 'prod-claude': { format: 'anthropic' } })
        expect(new Headers((fetcher.mock.calls[0] as [string, RequestInit])[1].headers).get('x-api-key')).toBe('held')
    })
})
