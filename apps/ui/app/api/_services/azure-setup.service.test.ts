import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { BoxConnection } from '@/lib/engine/types'
import type { ArmDeployment } from '@/lib/azure/arm'
import { azureFinish } from './azure-setup.service'

const service = vi.hoisted(() => ({
    createAiConnection: vi.fn(),
    listAiConnections: vi.fn(),
    updateAiConnection: vi.fn(),
    updateAiConnectionKeys: vi.fn(),
}))
const arm = vi.hoisted(() => ({
    listDeployments: vi.fn(),
    listKeys: vi.fn(async () => 'key-of-today'),
    getAccount: vi.fn(async () => ({ name: 'acme', resourceGroup: 'rerun', region: 'swedencentral', endpoint: 'https://acme.services.ai.azure.com/', provisioningState: 'Succeeded' })),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/app/api/_services/ai-connection.service', () => service)
vi.mock('@/lib/azure/arm', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/azure/arm')>()), ...arm }))

const connection = (overrides: Partial<BoxConnection>): BoxConnection => ({ id: 'conn', name: 'Microsoft Azure', provider: 'azure', baseUrl: '', models: [], extraModels: [], createdAt: '2026-12-17T00:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [], ...overrides })

const deployment = (name: string, format: string): ArmDeployment => ({ name, format, model: name, version: '1', sku: 'GlobalStandard', capacity: 50, provisioningState: 'Succeeded' })

const request = { subscriptionId: 'sub', resourceGroup: 'rerun', account: 'acme', region: 'swedencentral', name: 'Microsoft Azure', unavailable: [] }

beforeEach(() => {
    for (const mock of Object.values(service)) mock.mockReset()
    arm.listDeployments.mockReset().mockResolvedValue([deployment('gpt-5.4-mini', 'OpenAI'), deployment('claude-sonnet-5-5', 'Anthropic')])
    service.createAiConnection.mockResolvedValue(connection({ id: 'new' }))
    service.updateAiConnection.mockImplementation(async (_workspace: number, id: string) => connection({ id }))
})

describe('the end of the Microsoft sign-in', () => {
    it('makes a connection for a resource the workspace does not reach yet', async () => {
        service.listAiConnections.mockResolvedValue({ connections: [connection({ id: 'other', baseUrl: 'https://other.services.ai.azure.com' })] })
        const done = await azureFinish(7, 'token', request)
        expect(done).toMatchObject({ status: 'connected', connection: { id: 'new' } })
        expect(service.createAiConnection.mock.calls[0]?.[1]).toMatchObject({ provider: 'azure', models: ['gpt-5.4-mini', 'claude-sonnet-5-5'], keys: { AZURE_API_KEY: 'key-of-today' } })
    })

    it('adds the deployments of today to the connection that already reaches the resource, under any of its hosts', async () => {
        service.listAiConnections.mockResolvedValue({ connections: [connection({ id: 'prod', name: 'Azure (prod)', baseUrl: 'https://acme.openai.azure.com' })] })
        const done = await azureFinish(7, 'token', request)
        expect(done).toMatchObject({ status: 'connected', connection: { id: 'prod' } })
        expect(service.createAiConnection).not.toHaveBeenCalled()
        expect(service.updateAiConnectionKeys).toHaveBeenCalledWith(7, 'prod', { set: { AZURE_API_KEY: 'key-of-today' } }, { signedIn: true })
        expect(service.updateAiConnection.mock.calls[0]?.[2]).toMatchObject({ models: ['gpt-5.4-mini', 'claude-sonnet-5-5'], azure: { deployments: { 'claude-sonnet-5-5': { format: 'anthropic' } } } })
    })
})
