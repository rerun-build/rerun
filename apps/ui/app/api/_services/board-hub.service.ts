import { workspaceActor } from '@/app/api/_auth/access'
import { toBoxScope } from '@/app/api/_auth/box-scope'
import type { Database } from '@/app/api/database.types'
import { AGENT_SPAN, agentsOverlap, isPlaced } from '@/lib/board/iso'
import { permissionsOfMembership } from '@/lib/auth/role-permissions'
import { boxAccessRule, toAccessLevel } from '@/lib/board/box-access'
import { agentAnchorRange, spaceBounds } from '@/lib/board/space-layout'
import type { GridPosition } from '@/lib/board/types'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { moveAgentToBox } from './agent.service'

const BOARD_TOOLS = new Set(['board_look', 'board_move'])

export function isBoardHubTool(name: string): boolean {
    return BOARD_TOOLS.has(name)
}

type ServiceRoleClient = ReturnType<typeof createServiceRoleClient>
type BoxRow = { id: string; name: string | null; visibility: string; col_start: number; row_start: number; col_end: number; row_end: number }

const BOX_COLUMNS = ['id', 'name', 'visibility', 'col_start', 'row_start', 'col_end', 'row_end'] as const
const boxName = (box: { name: string | null }) => box.name?.trim() || 'Box'

const anchorRange = (box: BoxRow) => agentAnchorRange(spaceBounds(box))

// The board is drawn in iso: a cell sits further right the larger col - row is, and lower the larger
// col + row is. "Top", "left"… are what a person sees, so the coworker gets them already worked out.
function cornersOf(range: ReturnType<typeof anchorRange>) {
    return {
        top: { col: range.colMin, row: range.rowMin },
        right: { col: range.colMax, row: range.rowMin },
        bottom: { col: range.colMax, row: range.rowMax },
        left: { col: range.colMin, row: range.rowMax },
    }
}

// A coworker only ever looks at and moves itself: the id is the one the engine key and the
// x-rerun-agent header resolved, never an argument.
export async function dispatchBoardHubTool(callerAgentId: string, workspaceId: number, name: string, args: Record<string, unknown>): Promise<unknown> {
    const supabase = createServiceRoleClient()
    const { agent, box } = await readOwnPlace(supabase, callerAgentId, workspaceId)
    if (name === 'board_look') return lookAround(supabase, callerAgentId, workspaceId, agent, box)
    if (typeof args.box === 'string' && args.box.trim()) return moveToBox(supabase, callerAgentId, workspaceId, box, args.box)
    return moveInBox(supabase, callerAgentId, box, args.col, args.row)
}

async function readOwnPlace(supabase: ServiceRoleClient, agentId: string, workspaceId: number) {
    const { data: agent, error } = await selectMaybeSingle(supabase, 'agents', ['space_id', 'workspace_id', 'col', 'row'] as const, { id: agentId })
    if (error) throw new Error(`Could not read your place on the board: ${error.message}`)
    if (!agent || agent.workspace_id !== workspaceId) throw new Error('Coworker not found.')
    if (!agent.space_id) throw new Error('You are not in a Box: ask to be placed on the board.')
    const { data: box, error: boxError } = await selectMaybeSingle(supabase, 'spaces', BOX_COLUMNS, { id: agent.space_id })
    if (boxError) throw new Error(`Could not read your Box: ${boxError.message}`)
    if (!box) throw new Error('Your Box was not found.')
    return { agent, box }
}

// Changing Box changes who sees the coworker, its conversations, and who manages it. The hub does not
// know which member asked, so on its own a coworker only goes where every member reaches it exactly as
// in its Box: same level for each, under the rule the board and the server apply.
async function readSameReach(supabase: ServiceRoleClient, workspaceId: number) {
    const [{ data: members, error }, { data: roles, error: rolesError }, { data: grants, error: grantsError }] = await Promise.all([
        selectAll(supabase, 'workspace_members', ['user_id', 'role', 'role_id', 'box_scope'] as const, { workspace_id: workspaceId }),
        selectAll(supabase, 'workspace_roles', ['id', 'kind', 'permissions'] as const, { workspace_id: workspaceId }),
        selectAll(supabase, 'space_members', ['space_id', 'user_id', 'access'] as const, { workspace_id: workspaceId }),
    ])
    if (error || rolesError || grantsError) throw new Error(`Could not read who reaches the Boxes: ${(error ?? rolesError ?? grantsError)?.message}`)
    const roleById = new Map((roles ?? []).map(role => [role.id, role]))
    const grantOf = new Map((grants ?? []).map(grant => [`${grant.space_id}:${grant.user_id}`, toAccessLevel(grant.access)]))
    const accessOf = (member: NonNullable<typeof members>[number], box: BoxRow) =>
        boxAccessRule({ permissions: permissionsOfMembership({ role: member.role, roleRow: member.role_id ? roleById.get(member.role_id) : null }), grant: grantOf.get(`${box.id}:${member.user_id}`) ?? null, boxScope: toBoxScope(member.box_scope), visibility: box.visibility })
    return (from: BoxRow, to: BoxRow) => (members ?? []).every(member => accessOf(member, from) === accessOf(member, to))
}

async function readNeighbours(supabase: ServiceRoleClient, agentId: string, spaceId: string) {
    const { data, error } = await selectMany(supabase, 'agents', ['id', 'name', 'col', 'row'] as const, { space_id: spaceId, kind: 'coworker' })
    if (error) throw new Error(`Could not read who is in your Box: ${error.message}`)
    return (data ?? []).filter(other => other.id !== agentId && isPlaced(other))
}

async function lookAround(supabase: ServiceRoleClient, agentId: string, workspaceId: number, agent: { col: number; row: number }, box: BoxRow) {
    const [neighbours, reachable] = await Promise.all([readNeighbours(supabase, agentId, box.id), readReachableBoxes(supabase, workspaceId, box)])
    const range = anchorRange(box)
    return {
        box: boxName(box),
        you: isPlaced(agent) ? { col: agent.col, row: agent.row } : null,
        tileSpan: AGENT_SPAN,
        cols: { min: range.colMin, max: range.colMax },
        rows: { min: range.rowMin, max: range.rowMax },
        corners: cornersOf(range),
        others: neighbours.map(({ name, col, row }) => ({ name, col, row })),
        boxesYouCanMoveTo: reachable.map(boxName),
    }
}

async function moveInBox(supabase: ServiceRoleClient, agentId: string, box: BoxRow, col: unknown, row: unknown) {
    if (!Number.isInteger(col) || !Number.isInteger(row)) throw new Error('Give a whole col and row of your Box, or the name of a Box.')
    const spot: GridPosition = { col: col as number, row: row as number }
    const range = anchorRange(box)
    if (spot.col < range.colMin || spot.col > range.colMax || spot.row < range.rowMin || spot.row > range.rowMax) {
        throw new Error(`That cell is outside your Box: col ${range.colMin} to ${range.colMax}, row ${range.rowMin} to ${range.rowMax}.`)
    }
    const blocker = (await readNeighbours(supabase, agentId, box.id)).find(other => agentsOverlap(spot, other))
    if (blocker) throw new Error(`${blocker.name} is already standing there.`)

    const { error } = await supabase.from('agents').update<Database['public']['Tables']['agents']['Update']>(spot).eq('id', agentId)
    if (error) throw new Error(`Could not move you: ${error.message}`)
    return { box: boxName(box), position: spot }
}

// Only the Boxes it may go to on its own: the others, restricted ones included, are never named.
async function readReachableBoxes(supabase: ServiceRoleClient, workspaceId: number, here: BoxRow) {
    const [{ data: boxes, error }, sameReach] = await Promise.all([selectMany(supabase, 'spaces', BOX_COLUMNS, { workspace_id: workspaceId, id: { neq: here.id } }), readSameReach(supabase, workspaceId)])
    if (error) throw new Error(`Could not read the Boxes: ${error.message}`)
    return (boxes ?? []).filter(box => sameReach(here, box))
}

async function moveToBox(supabase: ServiceRoleClient, agentId: string, workspaceId: number, here: BoxRow, wanted: string) {
    const key = wanted.trim().toLowerCase()
    if (boxName(here).toLowerCase() === key) return { box: boxName(here), position: null, note: 'You are already in this Box.' }
    const reachable = await readReachableBoxes(supabase, workspaceId, here)
    const matches = reachable.filter(box => boxName(box).toLowerCase() === key)
    if (!matches.length) {
        const elsewhere = reachable.length ? ` You can move on your own to: ${reachable.map(boxName).join(', ')}.` : ''
        throw new Error(`No Box you can move to on your own is called "${wanted.trim()}".${elsewhere} Anywhere else, ask someone who manages the Boxes to move you from the board.`)
    }
    if (matches.length > 1) throw new Error(`Several Boxes are called "${wanted.trim()}": ask which one, or to be moved from the board.`)
    const target = matches[0]

    const moved = await moveAgentToBox(agentId, target.id, workspaceActor(workspaceId))
    if (!moved.ok) throw new Error(moved.error)
    return { box: boxName(target), position: moved.position }
}
