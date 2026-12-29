import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BoxConnection, EngineConnection } from '@/lib/engine/types'
import { EngineRequestError } from '@/lib/engine/client'
import { createAiConnection, updateAiConnection } from './ai-connection.service'

type EngineClient = typeof import('@/lib/engine/client')

const engine = vi.hoisted(() => ({
    createConnection: vi.fn<EngineClient['createConnection']>(),
    patchConnection: vi.fn<EngineClient['patchConnection']>(),
    listConnections: vi.fn<EngineClient['listConnections']>(),
    supportsAzure: vi.fn<EngineClient['supportsAzure']>(),
}))

vi.mock('@/lib/brand/server', () => ({ getBrand: async () => null }))
vi.mock('@/lib/net/public-fetch', () => ({ assertPublicUrl: async () => {} }))
vi.mock('@/lib/engine/verify-provider-key', () => ({ providerKeyProblem: async () => null }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: async (): Promise<Partial<EngineConnection>> => ({}), findWorkspaceEngine: async () => ({ conn: {} }), ensureWorkspaceEngine: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<EngineClient>()), ...engine }))

const azure = (overrides: Partial<BoxConnection> = {}): BoxConnection => ({
    id: 'conn-azure',
    name: 'Microsoft Azure',
    provider: 'azure',
    baseUrl: 'https://acme.services.ai.azure.com',
    models: ['gpt-5.4-mini'],
    extraModels: [],
    createdAt: '2026-12-17T00:00:00.000Z',
    connected: true,
    credentialRejected: false,
    planLimits: null,
    cliModels: null,
    providerModels: null,
    discoveredModels: null,
    customHeaders: [],
    ...overrides,
})

const create = (baseUrl: string) => createAiConnection(7, { name: 'Microsoft Azure', provider: 'azure', baseUrl, models: ['gpt-5.4-mini'], extraModels: [], keys: { AZURE_API_KEY: 'k' } })

// What the engine answers when its probe of the deployments is turned down.
const probeRefused = (error: string) => new EngineRequestError(`rerun-engine POST /connections failed: 400 ${JSON.stringify({ error })}`, 400)

beforeEach(() => {
    engine.createConnection.mockReset().mockResolvedValue(azure())
    engine.patchConnection.mockReset().mockResolvedValue(azure())
    engine.listConnections.mockReset().mockResolvedValue({ connections: [azure()], default: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: false, routes: [] }, spaceRoutes: {} })
    engine.supportsAzure.mockReset().mockResolvedValue(true)
})

describe('an Azure resource added by hand', () => {
    it('keeps the host the person pasted, without its path: a classic Azure OpenAI resource has no other', async () => {
        await create('https://acme.openai.azure.com/openai/v1/')
        expect(engine.createConnection.mock.calls[0]?.[1]).toMatchObject({ provider: 'azure', baseUrl: 'https://acme.openai.azure.com', models: ['gpt-5.4-mini'] })
    })

    it('refuses an address that is not an Azure resource before the key goes anywhere', async () => {
        await expect(create('https://evil.example.com/openai/v1')).rejects.toMatchObject({ code: 'azureEndpointInvalid' })
        expect(engine.createConnection).not.toHaveBeenCalled()
    })

    it('is refused on a machine whose engine predates Azure', async () => {
        engine.supportsAzure.mockResolvedValue(false)
        await expect(create('https://acme.services.ai.azure.com')).rejects.toMatchObject({ code: 'azureNeedsUpdate' })
    })

    it('says which key or deployment the probe found wrong', async () => {
        engine.createConnection.mockRejectedValueOnce(probeRefused('Azure refused the key of this resource: Access denied due to invalid subscription key or wrong API endpoint.'))
        await expect(create('https://acme.services.ai.azure.com')).rejects.toMatchObject({ code: 'azureKeyRefused' })
        engine.createConnection.mockRejectedValueOnce(probeRefused('Azure resource has no deployment `gpt-9`'))
        await expect(create('https://acme.services.ai.azure.com')).rejects.toMatchObject({ code: 'azureDeploymentMissing', params: { deployment: 'gpt-9' } })
        engine.createConnection.mockRejectedValueOnce(probeRefused('Azure could not tell what this deployment is `prod-claude`: Data retention required'))
        await expect(create('https://acme.services.ai.azure.com')).rejects.toMatchObject({ code: 'azureProbeFailed', params: { reason: 'Data retention required' } })
        engine.createConnection.mockRejectedValueOnce(probeRefused('This Azure resource is already connected here (Azure (prod))'))
        await expect(create('https://acme.openai.azure.com')).rejects.toMatchObject({ code: 'azureResourceTaken', params: { name: 'Azure (prod)' } })
    })

    it('says so for a deployment added later too', async () => {
        engine.patchConnection.mockRejectedValueOnce(probeRefused('Azure resource has no deployment `typo`'))
        await expect(updateAiConnection(7, 'conn-azure', { models: ['gpt-5.4-mini', 'typo'] })).rejects.toMatchObject({ code: 'azureDeploymentMissing', params: { deployment: 'typo' } })
    })
})
