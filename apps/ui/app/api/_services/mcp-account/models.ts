import { z } from 'zod'

import { assertPermission, assertRoleHolds } from '@/app/api/_auth/permissions'
import { assertActorFeature } from '@/lib/workspace/features.server'
import { AppError } from '@/lib/i18n/action-error'
import { setBoxBackups as engineSetBoxBackups, setBoxDefault as engineSetBoxDefault, supportsModelRoutes } from '@/lib/engine/client'
import { mcpArg, parseArgs, requireConfirmation } from '@/lib/mcp/args'
import { connectionModels, readModelPin } from '@/lib/mcp/model-pin'

import { enableSmartRoutingForAllCoworkers } from '../agent-model.service'
import { setWorkspaceRoutes } from '../ai-connection.service'
import { getWorkspaceConnection } from '../workspace-engine.service'
import type { AccountToolHandler } from './context'
import { readBackupChain, readRoutes, routingView, workspaceBackupsView } from './model-pin'

const defaultModelArgs = z.object({ connectionId: mcpArg.required('connectionId'), model: mcpArg.required('model') })
const backupModelsArgs = z.object({ creditLastResort: mcpArg.boolean() })
const modelRoutesArgs = z.object({ enabled: mcpArg.boolean() })

export const modelTools: Record<string, AccountToolHandler> = {
    list_ai_connections: async ({ workspaceId, listConnections }) => {
        const { connections, default: workspaceDefault, backups, routes } = await listConnections(await getWorkspaceConnection(workspaceId))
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
            backups: workspaceBackupsView(backups, connections),
            routing: routingView(routes, connections),
        }
    },

    set_default_model: async ({ actor, workspaceId, args, listConnections }) => {
        await assertPermission(actor, 'ai.routing', 'adminOnlyDefaultModel')
        const conn = await getWorkspaceConnection(workspaceId)
        const { connections } = await listConnections(conn)
        const pin = readModelPin(parseArgs(defaultModelArgs, args), connections)
        if (!pin?.connectionId || !pin.model) throw new Error('set_default_model needs a connectionId and a model.')
        await engineSetBoxDefault(conn, { connectionId: pin.connectionId, model: pin.model })
        return { default: { connectionId: pin.connectionId, connectionName: connections.find(connection => connection.id === pin.connectionId)?.name ?? null, provider: pin.provider, model: pin.model } }
    },

    set_backup_models: async ({ actor, workspaceId, args, listConnections }) => {
        await assertActorFeature(actor, 'aiProviders')
        assertRoleHolds(actor, 'ai.routing', 'adminOnlyBackupModels')
        const chain = readBackupChain(args.backups)
        const { creditLastResort } = parseArgs(backupModelsArgs, args)
        const conn = await getWorkspaceConnection(workspaceId)
        const current = await listConnections(conn)
        await engineSetBoxBackups(conn, { backups: chain, rerunCreditLastResort: creditLastResort ?? current.backups.rerunCreditLastResort })
        const saved = await listConnections(conn)
        return { backups: workspaceBackupsView(saved.backups, saved.connections) }
    },

    set_model_routes: async ({ actor, workspaceId, args, listConnections }) => {
        await assertActorFeature(actor, 'aiProviders')
        assertRoleHolds(actor, 'ai.routing', 'adminOnlyAiProviders')
        const conn = await getWorkspaceConnection(workspaceId)
        if (!(await supportsModelRoutes(conn))) throw new AppError('smartRoutingNeedsUpdate')
        const { enabled } = parseArgs(modelRoutesArgs, args)
        const current = await listConnections(conn)
        const routes = readRoutes(args.routes, current.routes, current.connections)
        const dropped = current.routes.routes.filter(saved => !routes.some(route => route.id === saved.id))
        if (dropped.length > 0) requireConfirmation(args, dropped.map(route => `the route "${route.name}"`).join(', '))
        await setWorkspaceRoutes(workspaceId, { enabled: enabled ?? current.routes.enabled, routes })
        const saved = await listConnections(conn)
        return { routing: routingView(saved.routes, saved.connections) }
    },

    enable_smart_routing_for_all: async ({ actor, workspaceId }) => enableSmartRoutingForAllCoworkers(actor, workspaceId),
}
