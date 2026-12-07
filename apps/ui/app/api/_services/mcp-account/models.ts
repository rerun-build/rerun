import { z } from 'zod'

import { AccessDeniedError, isAdminActor } from '@/app/api/_auth/access'
import { setBoxDefault as engineSetBoxDefault } from '@/lib/engine/client'
import { mcpArg, parseArgs } from '@/lib/mcp/args'
import { connectionModels, readModelPin } from '@/lib/mcp/model-pin'

import { getWorkspaceConnection } from '../workspace-engine.service'
import type { AccountToolHandler } from './context'

const defaultModelArgs = z.object({ connectionId: mcpArg.required('connectionId'), model: mcpArg.required('model') })

export const modelTools: Record<string, AccountToolHandler> = {
    list_ai_connections: async ({ workspaceId, listConnections }) => {
        const { connections, default: workspaceDefault } = await listConnections(await getWorkspaceConnection(workspaceId))
        return {
            default: workspaceDefault ? { ...workspaceDefault, connectionName: connections.find(connection => connection.id === workspaceDefault.connectionId)?.name ?? null } : null,
            connections: connections.map(connection => ({
                id: connection.id,
                name: connection.name,
                provider: connection.provider,
                models: connectionModels(connection),
                connected: connection.connected,
                isDefault: workspaceDefault?.connectionId === connection.id,
            })),
        }
    },

    set_default_model: async ({ actor, workspaceId, args, listConnections }) => {
        if (!isAdminActor(actor)) throw new AccessDeniedError('adminOnlyDefaultModel')
        const conn = await getWorkspaceConnection(workspaceId)
        const { connections } = await listConnections(conn)
        const pin = readModelPin(parseArgs(defaultModelArgs, args), connections)
        if (!pin?.connectionId || !pin.model) throw new Error('set_default_model needs a connectionId and a model.')
        await engineSetBoxDefault(conn, { connectionId: pin.connectionId, model: pin.model })
        return { default: { connectionId: pin.connectionId, connectionName: connections.find(connection => connection.id === pin.connectionId)?.name ?? null, provider: pin.provider, model: pin.model } }
    },
}
