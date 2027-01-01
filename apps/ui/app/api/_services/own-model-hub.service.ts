import 'server-only'

import type { Actor } from '@/app/api/_auth/access'
import { setAgentModelAs } from '@/app/api/_services/agent-model.service'
import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { listWorkspaceConnections } from '@/app/api/_services/mcp-account.service'
import { projectRunsOn } from '@/app/api/_services/mcp-account/model-pin'
import { getAgent as engineGetAgent } from '@/lib/engine/client'
import type { BoxConnection } from '@/lib/engine/types'
import { asString } from '@/lib/mcp/args'
import { connectionModels, readEffort, readModelPin, servedModel } from '@/lib/mcp/model-pin'
import { assertToolAllowed } from '@/lib/workspace/features.server'
import { errorMessage } from '@rerun/contracts'

const SET_OWN_MODEL_TOOL = 'set_own_model'

export function isOwnModelHubTool(name: string): name is typeof SET_OWN_MODEL_TOOL {
    return name === SET_OWN_MODEL_TOOL
}

function availableModels(connections: BoxConnection[]): string {
    const lines = connections.filter(connection => connection.connected).flatMap(connection => {
        const models = connectionModels(connection)
        return models.length > 0 ? [`${connection.name} (connectionId ${connection.id}): ${models.join(', ')}`] : []
    })
    return lines.length > 0 ? lines.join('; ') : 'none'
}

// A coworker, or the Chief of Staff, switching its own model because the person it chats with asked:
// the change the picker makes, with that person's right to make it. A run nobody speaks for (a routine,
// a trigger, a webhook) changes nothing.
export async function setOwnModel(callerAgentId: string, actor: Actor, args: Record<string, unknown>): Promise<unknown> {
    if (actor.kind !== 'user') throw new Error('Only the person you chat with can have you switch model, from a chat: nothing was changed. Tell them they can pick it in the model picker of the chat.')
    await assertToolAllowed(actor, SET_OWN_MODEL_TOOL, args)
    const model = asString(args.model)?.trim()
    if (!model) throw new Error('Pass the model to switch to, from the models ai_status lists.')
    const connectionId = asString(args.connectionId)?.trim() || undefined

    const { conn, engineAgentId } = await resolveRunTarget(callerAgentId, 'coworkers.edit', actor)
    const [{ connections }, current] = await Promise.all([listWorkspaceConnections(conn), engineGetAgent(conn, engineAgentId)])
    const signedIn = connections.filter(connection => connection.connected)
    if (!connectionId && !signedIn.some(connection => servedModel(connection, model))) {
        throw new Error(`No AI connection of this workspace runs "${model}", so nothing was changed. Tell the user, with what it can run: ${availableModels(connections)}.`)
    }
    let pin
    try {
        pin = readModelPin({ model, ...(connectionId ? { connectionId } : {}) }, connectionId ? connections : signedIn, current.resolvedConnectionId)
    } catch (err) {
        throw new Error(`${errorMessage(err)} Nothing was changed. What this workspace can run: ${availableModels(connections)}.`)
    }
    if (!pin?.connectionId || !pin.model) throw new Error('Pass the model to switch to, from the models ai_status lists.')

    const effort = readEffort({}, pin, { provider: pin.provider, model: pin.model }, current.config.model ? current.config.effort : null)
    const patched = await setAgentModelAs(actor, callerAgentId, { connectionId: pin.connectionId, model: pin.model, ...(effort !== undefined ? { effort } : {}) })
    return {
        runsOn: projectRunsOn(patched, connections),
        note: 'Saved as your model in every conversation, shown in the model picker. This reply still runs on the previous model: the next message runs on the new one.',
    }
}
