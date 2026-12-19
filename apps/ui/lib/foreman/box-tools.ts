import 'server-only'

import { workspaceActor, type Actor } from '@/app/api/_auth/access'
import { createBoxes, deleteBox, moveBox, renameBox } from '@/app/api/_services/box.service'
import { BOARD_DIRECTIONS } from '@/lib/board/space-layout'
import { MAX_BOXES_PER_CALL } from '@/lib/mcp/agent-tools'
import { asNumber, asString, asStringArray, requireConfirmation, requireString } from '@/lib/mcp/args'

// No MCP tool covers the Boxes, but the app's own server actions do: the engine foreman's Box tools
// are dispatched onto them here (app/api/_services/foreman-hub.service.ts).
export async function dispatchBoxTool(ctx: { workspaceId: number; userId: string; actor?: Actor }, name: string, args: Record<string, unknown>): Promise<unknown> {
    const actor = ctx.actor ?? workspaceActor(ctx.workspaceId)
    switch (name) {
        case 'create_boxes': {
            const names = asStringArray(args.names)
            if (!names.length) throw new Error('create_boxes needs at least one name: one per division of the organisation you are laying out.')
            if (names.length > MAX_BOXES_PER_CALL) throw new Error(`create_boxes takes ${MAX_BOXES_PER_CALL} names at most in one call: send the others in a second one.`)

            const results = await createBoxes({ workspaceId: ctx.workspaceId, userId: ctx.userId, actor, names })
            // A Box that failed is reported beside the ones that landed rather than thrown: half an
            // organisation on the board is a sentence the foreman has to say, not a turn that dies.
            const failed = results.flatMap((result, index) => (result.ok ? [] : [{ name: names[index], error: result.error }]))
            if (!results.some(result => result.ok)) throw new Error(failed[0]?.error ?? 'No Box could be created.')

            // The far corners travel with them: the agents of this team are placed inside those
            // bounds in the same turn, before any board map has been drawn again.
            const boxes = results.flatMap(result => (result.ok ? [{ boxId: result.spaceId, name: result.name, col: result.colStart, row: result.rowStart, colEnd: result.colEnd, rowEnd: result.rowEnd }] : []))
            return failed.length ? { boxes, failed } : { boxes }
        }
        case 'rename_box': {
            await renameBox(actor, requireString(args.boxId, 'boxId'), requireString(args.name, 'name'))
            return { ok: true }
        }
        case 'move_box': {
            const boxId = requireString(args.boxId, 'boxId')
            const nextTo = asString(args.nextTo)
            const side = BOARD_DIRECTIONS.find(known => known === args.side)
            const col = asNumber(args.col)
            const row = asNumber(args.row)
            const placement = nextTo && side ? { nextTo, side } : col !== undefined && row !== undefined ? { col: Math.round(col), row: Math.round(row) } : null
            if (!placement) throw new Error(`move_box needs nextTo with a side (${BOARD_DIRECTIONS.join(', ')}), or col and row.`)

            const moved = await moveBox(actor, boxId, placement)
            if (!moved.ok) throw new Error(moved.blockedBy ? `Box "${moved.blockedBy.name}" (id ${moved.blockedBy.id}) stands there. Move that Box first, or pick another side.` : 'Another Box stands there. Pick another side or another spot.')
            return { boxId, col: moved.rect.colStart, row: moved.rect.rowStart, colEnd: moved.rect.colEnd, rowEnd: moved.rect.rowEnd, coworkersMoved: moved.carried }
        }
        case 'delete_box': {
            requireConfirmation(args, 'a Box')
            await deleteBox(actor, requireString(args.boxId, 'boxId'))
            return { ok: true }
        }
        default:
            throw new Error(`Unknown tool: ${name}`)
    }
}
