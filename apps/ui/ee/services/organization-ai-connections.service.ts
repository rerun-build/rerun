import 'server-only'

import { CONNECTION_TOKEN_KEY, customEndpointKeys, customHeaderNames, type AddedWorkspaceAiConnection, type AddWorkspaceAiConnection, type BoxDefaultModel, type ConnectionUsage } from '@rerun/contracts'

import { createAiConnection, deleteAiConnection, listAiConnections, MachineUnavailableError, probedCustomEndpoint, setWorkspaceDefaultModel, updateAiConnectionKeys } from '@/app/api/_services/ai-connection.service'
import { isMachineRefusal, OrganizationApiFailure } from '@/ee/lib/organization-api/errors'
import { EngineRequestError, engineRefusal, EngineUnreachableError } from '@/lib/engine/client/errors'
import { AppError, refusal } from '@/lib/i18n/action-error'

import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'

function connectionNotFound(): OrganizationApiFailure {
    return new OrganizationApiFailure(404, 'not_found', refusal('providerGoneFromMachine').error, 'providerGoneFromMachine')
}

// What the machine refuses or cannot answer, said to the integration instead of a bare 500.
async function answeringMachineErrors<T>(work: () => Promise<T>): Promise<T> {
    try {
        return await work()
    } catch (err) {
        if (err instanceof MachineUnavailableError) throw new AppError(err.failure.code ?? 'noMachine', err.failure.params)
        if (err instanceof EngineUnreachableError) throw new AppError('workspaceMachineNotAnswering')
        if (err instanceof EngineRequestError && err.status === 404) throw connectionNotFound()
        if (isMachineRefusal(err)) {
            throw new OrganizationApiFailure(422, 'refused', engineRefusal(err) ?? refusal('machineRefusedChange').error, 'machineRefusedChange')
        }
        throw err
    }
}

async function requireCustomConnection(workspaceId: number, connectionId: string): Promise<{ default: BoxDefaultModel | null }> {
    const list = await listAiConnections(workspaceId)
    const target = list.connections.find(connection => connection.id === connectionId)
    if (!target) throw connectionNotFound()
    if (target.provider !== 'custom') throw new OrganizationApiFailure(422, 'refused', 'Only a custom endpoint can be changed here. The other AI providers of a workspace are managed in the app.')
    return { default: list.default }
}

// The connection exists by now: a default that did not move is told in the answer, since an error would
// have the caller add the same endpoint a second time.
async function madeDefault(workspaceId: number, pick: BoxDefaultModel): Promise<boolean> {
    try {
        await setWorkspaceDefaultModel(workspaceId, pick)
        return true
    } catch (error) {
        console.error('[organization] could not make a new connection the default', workspaceId, error)
        return false
    }
}

// A machine with no default gives it to the first provider whose keys it receives. Nobody asked for it
// here, so it goes back to none. Answers whether the connection still holds it.
async function keepsAdoptedDefault(workspaceId: number, connectionId: string): Promise<boolean> {
    let adopted = false
    try {
        adopted = (await listAiConnections(workspaceId)).default?.connectionId === connectionId
        if (adopted) await setWorkspaceDefaultModel(workspaceId, null)
        return false
    } catch (error) {
        console.error('[organization] could not hand back the default a connection adopted', workspaceId, error)
        return adopted
    }
}

export async function addWorkspaceAiConnection(ctx: OrganizationContext, workspaceId: number, input: AddWorkspaceAiConnection): Promise<AddedWorkspaceAiConnection> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const { name, apiKey, headers = {}, makeDefault } = input
    return answeringMachineErrors(async () => {
        const endpoint = await probedCustomEndpoint(workspaceId, { baseUrl: input.baseUrl, apiKey, model: input.models?.[0], headers })
        const models = input.models ? [...new Set(input.models)] : endpoint.models
        const keys = customEndpointKeys(apiKey, headers)
        const { id } = await createAiConnection(workspaceId, { name, provider: 'custom', baseUrl: endpoint.baseUrl, models, extraModels: [], keys })
        const isDefault = makeDefault ? await madeDefault(workspaceId, { connectionId: id, model: models[0] }) : await keepsAdoptedDefault(workspaceId, id)
        return { connectionId: id, name, baseUrl: endpoint.baseUrl, models, headerNames: customHeaderNames(Object.keys(keys)), isDefault }
    })
}

export async function replaceWorkspaceAiConnectionKey(ctx: OrganizationContext, workspaceId: number, connectionId: string, apiKey: string): Promise<void> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    await answeringMachineErrors(async () => {
        const before = await requireCustomConnection(workspaceId, connectionId)
        await updateAiConnectionKeys(workspaceId, connectionId, { set: { [CONNECTION_TOKEN_KEY.custom]: apiKey } })
        if (!before.default) await keepsAdoptedDefault(workspaceId, connectionId)
    })
}

export async function deleteWorkspaceAiConnection(ctx: OrganizationContext, workspaceId: number, connectionId: string): Promise<ConnectionUsage> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    return answeringMachineErrors(async () => {
        await requireCustomConnection(workspaceId, connectionId)
        return deleteAiConnection(workspaceId, connectionId)
    })
}
