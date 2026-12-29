import { beforeEach, describe, expect, it, vi } from 'vitest'

import { AuthorizationError } from '@/app/api/_auth/errors'
import { apiFailureOf } from '@/ee/lib/organization-api/errors'
import { EngineRequestError, EngineUnreachableError } from '@/lib/engine/client/errors'
import { AppError, failure } from '@/lib/i18n/action-error'

type Connections = typeof import('@/app/api/_services/ai-connection.service')

const mocks = vi.hoisted(() => ({
    requireWorkspace: vi.fn(),
    probe: vi.fn<Connections['probedCustomEndpoint']>(),
    create: vi.fn<Connections['createAiConnection']>(),
    list: vi.fn(),
    setDefault: vi.fn<Connections['setWorkspaceDefaultModel']>(),
    updateKeys: vi.fn<Connections['updateAiConnectionKeys']>(),
    remove: vi.fn<Connections['deleteAiConnection']>(),
}))

vi.mock('./organization-context.service', () => ({ requireOrganizationWorkspace: mocks.requireWorkspace }))
vi.mock('@/app/api/_services/ai-connection.service', () => ({
    MachineUnavailableError: class extends Error {
        constructor(readonly failure: unknown) {
            super('no machine')
        }
    },
    probedCustomEndpoint: mocks.probe,
    createAiConnection: mocks.create,
    listAiConnections: mocks.list,
    setWorkspaceDefaultModel: mocks.setDefault,
    updateAiConnectionKeys: mocks.updateKeys,
    deleteAiConnection: mocks.remove,
}))

const { MachineUnavailableError } = await import('@/app/api/_services/ai-connection.service')
const { addWorkspaceAiConnection, deleteWorkspaceAiConnection, replaceWorkspaceAiConnectionKey } = await import('./organization-ai-connections.service')

const ctx = {} as Parameters<typeof addWorkspaceAiConnection>[0]
const KEY = 'sk-client-acme'
const ANSWERED = 'https://models.example.com/v1'
const input = { name: 'Agency models', baseUrl: 'https://models.example.com', apiKey: KEY, makeDefault: true }
const refusedWith = async (work: Promise<unknown>) => apiFailureOf(await work.then(() => null, err => err), 'test')

beforeEach(() => {
    vi.clearAllMocks()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.requireWorkspace.mockReset().mockResolvedValue({})
    mocks.probe.mockReset().mockResolvedValue({ baseUrl: ANSWERED, models: ['large', 'small'] })
    mocks.create.mockReset().mockResolvedValue({ id: 'conn-1' } as Awaited<ReturnType<Connections['createAiConnection']>>)
    mocks.list.mockReset().mockResolvedValue({ connections: [{ id: 'conn-1', provider: 'custom' }, { id: 'conn-claude', provider: 'claude' }, { id: 'rerun', provider: 'rerun' }], default: { connectionId: 'rerun', model: 'rerun-max' } })
    mocks.setDefault.mockReset().mockResolvedValue(undefined)
})

describe('addWorkspaceAiConnection', () => {
    it('adds the models the server lists, makes the first one the default, and never answers a secret', async () => {
        const added = await addWorkspaceAiConnection(ctx, 7, { ...input, headers: { 'X-Tenant': 'tenant-secret' } })
        expect(mocks.probe).toHaveBeenCalledWith(7, { baseUrl: input.baseUrl, apiKey: KEY, model: undefined, headers: { 'X-Tenant': 'tenant-secret' } })
        expect(mocks.create).toHaveBeenCalledWith(7, { name: 'Agency models', provider: 'custom', baseUrl: ANSWERED, models: ['large', 'small'], extraModels: [], keys: { CUSTOM_API_KEY: KEY, 'CUSTOM_HEADER_X-Tenant': 'tenant-secret' } })
        expect(mocks.setDefault).toHaveBeenCalledWith(7, { connectionId: 'conn-1', model: 'large' })
        expect(added).toEqual({ connectionId: 'conn-1', name: 'Agency models', baseUrl: ANSWERED, models: ['large', 'small'], headerNames: ['X-Tenant'], isDefault: true })
        expect(JSON.stringify(added)).not.toMatch(/sk-client-acme|tenant-secret/)
    })

    it('switches on the models asked for and nothing else, the first one tried and made the default', async () => {
        const added = await addWorkspaceAiConnection(ctx, 7, { ...input, models: ['tuned', 'small', 'tuned'] })
        expect(mocks.probe).toHaveBeenCalledWith(7, expect.objectContaining({ model: 'tuned' }))
        expect(added.models).toEqual(['tuned', 'small'])
        expect(mocks.setDefault).toHaveBeenCalledWith(7, { connectionId: 'conn-1', model: 'tuned' })
    })

    it('leaves the default alone when asked to', async () => {
        await expect(addWorkspaceAiConnection(ctx, 7, { ...input, makeDefault: false })).resolves.toMatchObject({ isDefault: false })
        expect(mocks.setDefault).not.toHaveBeenCalled()
    })

    it('hands back the default a machine without one gave it, and says so when it could not', async () => {
        mocks.list.mockResolvedValue({ connections: [], default: { connectionId: 'conn-1', model: 'large' } })
        await expect(addWorkspaceAiConnection(ctx, 7, { ...input, makeDefault: false })).resolves.toMatchObject({ isDefault: false })
        expect(mocks.setDefault).toHaveBeenCalledExactlyOnceWith(7, null)
        mocks.setDefault.mockRejectedValue(new EngineUnreachableError('timeout'))
        await expect(addWorkspaceAiConnection(ctx, 7, { ...input, makeDefault: false })).resolves.toMatchObject({ connectionId: 'conn-1', isDefault: true })
    })

    it('answers the connection it added even when the default did not move', async () => {
        mocks.setDefault.mockRejectedValue(new EngineUnreachableError('timeout'))
        await expect(addWorkspaceAiConnection(ctx, 7, input)).resolves.toMatchObject({ connectionId: 'conn-1', isDefault: false })
    })

    it('adds nothing when the address is refused or the workspace is not of the organization', async () => {
        mocks.probe.mockRejectedValue(new AppError('customUnauthorized'))
        expect(await refusedWith(addWorkspaceAiConnection(ctx, 7, input))).toMatchObject({ status: 422, body: { error: { reason: 'customUnauthorized' } } })
        mocks.requireWorkspace.mockRejectedValue(new AuthorizationError('workspaceNotFound'))
        expect(await refusedWith(addWorkspaceAiConnection(ctx, 7, input))).toMatchObject({ status: 404 })
        expect(mocks.probe).toHaveBeenCalledTimes(1)
        expect(mocks.create).not.toHaveBeenCalled()
    })

    it('says what keeps the machine from answering, and keeps an outage of ours a 500', async () => {
        const refusals: [Error, number, string | undefined][] = [
            [new MachineUnavailableError(failure('noMachine')), 422, 'noMachine'],
            [new EngineUnreachableError('timeout'), 422, 'workspaceMachineNotAnswering'],
            [new EngineRequestError('failed', 400, { method: 'POST', path: '/connections', body: { error: 'bad name' } }), 422, 'machineRefusedChange'],
            [new EngineRequestError('failed', 401), 500, undefined],
        ]
        for (const [error, status, reason] of refusals) {
            mocks.create.mockRejectedValueOnce(error)
            const answer = await refusedWith(addWorkspaceAiConnection(ctx, 7, input))
            expect(answer.status).toBe(status)
            expect(answer.body.error.reason).toBe(reason)
        }
    })
})

describe('a connection already there', () => {
    it('takes a new key, its headers left alone', async () => {
        await replaceWorkspaceAiConnectionKey(ctx, 7, 'conn-1', 'sk-next')
        expect(mocks.updateKeys).toHaveBeenCalledWith(7, 'conn-1', { set: { CUSTOM_API_KEY: 'sk-next' } })
        expect(mocks.setDefault).not.toHaveBeenCalled()
    })

    it('does not become the default by taking a new key, and stays it when it was', async () => {
        const connections = [{ id: 'conn-1', provider: 'custom' }]
        const held = { connections, default: { connectionId: 'conn-1', model: 'large' } }
        mocks.list.mockResolvedValue(held).mockResolvedValueOnce({ connections, default: null })
        await replaceWorkspaceAiConnectionKey(ctx, 7, 'conn-1', 'sk-next')
        expect(mocks.setDefault).toHaveBeenCalledExactlyOnceWith(7, null)
        await replaceWorkspaceAiConnectionKey(ctx, 7, 'conn-1', 'sk-last')
        expect(mocks.setDefault).toHaveBeenCalledTimes(1)
    })

    it('is removed, and says what moved back to the default', async () => {
        const released = { agents: [{ id: 'a1', name: 'Ada' }], automations: [], isBoxDefault: true }
        mocks.remove.mockResolvedValue(released)
        await expect(deleteWorkspaceAiConnection(ctx, 7, 'conn-1')).resolves.toEqual(released)
    })

    it('is only ever a custom endpoint of a workspace of the organization', async () => {
        for (const change of [(id: string) => replaceWorkspaceAiConnectionKey(ctx, 7, id, 'sk-next'), (id: string) => deleteWorkspaceAiConnection(ctx, 7, id)]) {
            expect(await refusedWith(change('conn-claude'))).toMatchObject({ status: 422 })
            expect(await refusedWith(change('rerun'))).toMatchObject({ status: 422 })
            expect(await refusedWith(change('../default'))).toMatchObject({ status: 404 })
            mocks.requireWorkspace.mockRejectedValueOnce(new AuthorizationError('workspaceNotFound'))
            expect(await refusedWith(change('conn-1'))).toMatchObject({ status: 404, body: { error: { reason: 'workspaceNotFound' } } })
        }
        expect(mocks.updateKeys).not.toHaveBeenCalled()
        expect(mocks.remove).not.toHaveBeenCalled()
    })
})
