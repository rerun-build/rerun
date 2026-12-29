import { z } from 'zod'

import { assertPermission, assertRoleHolds } from '@/app/api/_auth/permissions'
import { assertActorFeature } from '@/lib/workspace/features.server'
import { AppError } from '@/lib/i18n/action-error'
import { setBoxBackups as engineSetBoxBackups, setBoxDefault as engineSetBoxDefault, supportsBoxRoutes, supportsModelRoutes } from '@/lib/engine/client'
import type { BoxConnectionsList, EngineConnection } from '@/lib/engine/types'
import { mcpArg, parseArgs, requireConfirmation } from '@/lib/mcp/args'
import { connectionModels, readModelPin } from '@/lib/mcp/model-pin'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

import { enableSmartRoutingForAllCoworkers } from '../agent-model.service'
import { setSpaceRoutes, setWorkspaceRoutes } from '../model-routes.service'
import { getWorkspaceConnection } from '../workspace-engine.service'
import type { AccountToolHandler } from './context'
import { readBackupChain, readRoutes, routingView, workspaceBackupsView } from './model-pin'

const defaultModelArgs = z.object({ connectionId: mcpArg.required('connectionId'), model: mcpArg.required('model') })
const backupModelsArgs = z.object({ creditLastResort: mcpArg.boolean() })
const modelRoutesArgs = z.object({ enabled: mcpArg.boolean(), box: mcpArg.string() })

async function workspaceBoxes(workspaceId: number): Promise<{ id: string; name: string }[]> {
    const { data, error } = await selectMany(createServiceRoleClient(), 'spaces', ['id', 'name'] as const, { workspace_id: workspaceId })
    if (error) throw error
    return (data ?? []).map(box => ({ id: box.id, name: box.name ?? '' }))
}

// The routing as the tools show it, the Boxes with routes of their own named.
async function routingOf(workspaceId: number, list: BoxConnectionsList) {
    const boxes = Object.keys(list.spaceRoutes).length > 0 ? await workspaceBoxes(workspaceId) : []
    return routingView(list.routes, list.connections, boxes, list.spaceRoutes)
}

export const modelTools: Record<string, AccountToolHandler> = {
    list_ai_connections: async ({ workspaceId, listConnections }) => {
        const list = await listConnections(await getWorkspaceConnection(workspaceId))
        const { connections, default: workspaceDefault, backups } = list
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
            routing: await routingOf(workspaceId, list),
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
        const { enabled, box: boxArg } = parseArgs(modelRoutesArgs, args)
        const current = await listConnections(conn)
        if (boxArg) {
            await setRoutesOfBox(workspaceId, conn, boxArg, args, current)
            if (enabled !== undefined && enabled !== current.routes.enabled) await setWorkspaceRoutes(workspaceId, { ...current.routes, enabled })
            return { routing: await routingOf(workspaceId, await listConnections(conn)) }
        }
        const routes = readRoutes(args.routes, current.routes, current.connections)
        const dropped = current.routes.routes.filter(saved => !routes.some(route => route.id === saved.id))
        if (dropped.length > 0) requireConfirmation(args, dropped.map(route => `the route "${route.name}"`).join(', '))
        await setWorkspaceRoutes(workspaceId, { enabled: enabled ?? current.routes.enabled, routes })
        return { routing: await routingOf(workspaceId, await listConnections(conn)) }
    },

    enable_smart_routing_for_all: async ({ actor, workspaceId }) => enableSmartRoutingForAllCoworkers(actor, workspaceId),
}

// The routes of one Box, named by its id or its name: its own list, which starts from the one it
// follows, or null to send it back to the workspace's.
async function setRoutesOfBox(workspaceId: number, conn: EngineConnection, boxArg: string, args: Record<string, unknown>, current: BoxConnectionsList): Promise<void> {
    if (!(await supportsBoxRoutes(conn))) throw new AppError('smartRoutingNeedsUpdate')
    const boxes = await workspaceBoxes(workspaceId)
    const named = boxes.filter(candidate => candidate.name.toLowerCase() === boxArg.toLowerCase())
    if (named.length > 1 && !boxes.some(candidate => candidate.id === boxArg)) throw new Error(`${named.length} Boxes are named "${boxArg}": pass the id of one, ${named.map(candidate => `"${candidate.id}"`).join(' or ')}.`)
    const box = boxes.find(candidate => candidate.id === boxArg) ?? named[0]
    if (!box) throw new Error(`No Box is named "${boxArg}". The Boxes: ${boxes.map(candidate => `"${candidate.name}"`).join(', ') || 'none'}.`)
    const own = current.spaceRoutes[box.id]
    if (args.routes === null) {
        if (own) requireConfirmation(args, `the routes of the Box "${box.name}"`)
        return setSpaceRoutes(workspaceId, box.id, null)
    }
    const routes = readRoutes(args.routes, { ...current.routes, routes: own ?? current.routes.routes }, current.connections)
    const dropped = (own ?? []).filter(saved => !routes.some(route => route.id === saved.id))
    if (dropped.length > 0) requireConfirmation(args, dropped.map(route => `the route "${route.name}" of the Box "${box.name}"`).join(', '))
    await setSpaceRoutes(workspaceId, box.id, routes)
}
