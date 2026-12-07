import { z } from 'zod'

import { spaceAccessMap } from '@/app/api/_auth/access'
import { dispatchBoxTool } from '@/lib/foreman/box-tools'
import { mcpArg, parseArgs, requireConfirmation } from '@/lib/mcp/args'
import { memberBehindKey } from '@/lib/mcp/member'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMany } from '@/supabase/supabase-helpers'

import { deleteBox, renameBox } from '../box.service'
import { listWorkspaceAgents, type AccountToolHandler } from './context'

const renameBoxArgs = z.object({ spaceId: mcpArg.required('spaceId'), name: mcpArg.required('name') })
const deleteBoxArgs = z.object({ spaceId: mcpArg.required('spaceId') })

export const boxTools: Record<string, AccountToolHandler> = {
    list_spaces: async ({ actor, workspaceId }) => {
        const supabase = createServiceRoleClient()
        const [{ data: spaces }, agents, visible] = await Promise.all([selectMany(supabase, 'spaces', ['id', 'name', 'created_at'] as const, { workspace_id: workspaceId }), listWorkspaceAgents(workspaceId), spaceAccessMap(actor)])
        return {
            spaces: (spaces ?? []).filter(space => (visible.get(space.id) ?? 'none') !== 'none').map(space => ({
                id: space.id,
                name: space.name ?? 'Box',
                agentCount: agents.filter(agent => agent.space_id === space.id).length,
                createdAt: space.created_at,
                access: visible.get(space.id),
            })),
        }
    },

    // Its arguments are read by the Chief of Staff's own create_boxes.
    create_boxes: async ({ actor, workspaceId, args }) => {
        const { userId } = memberBehindKey(actor)
        const { boxes, failed } = (await dispatchBoxTool({ workspaceId, userId, actor }, 'create_boxes', args)) as { boxes: { boxId: string; name: string }[]; failed?: { name: string; error: string }[] }
        return { boxes: boxes.map(box => ({ spaceId: box.boxId, name: box.name })), ...(failed ? { failed } : {}) }
    },

    rename_box: async ({ actor, args }) => {
        const { spaceId, name } = parseArgs(renameBoxArgs, args)
        await renameBox(actor, spaceId, name)
        return { spaceId, renamed: true }
    },

    delete_box: async ({ actor, args }) => {
        requireConfirmation(args, 'the Box')
        const { spaceId } = parseArgs(deleteBoxArgs, args)
        await deleteBox(actor, spaceId)
        return { spaceId, deleted: true }
    },
}
