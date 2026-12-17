import { PERMISSION_GROUPS, type PermissionGroupId, type PermissionKey } from '@rerun/contracts'

import { UNPLACED_COL } from '@/lib/board/iso'
import type { Tables } from '@/app/api/database.types'

export const AGENT_COLUMNS = ['id', 'name', 'handle', 'description', 'space_id', 'col', 'row', 'disabled_at'] as const
export const SPACE_COLUMNS = ['id', 'name', 'col_start', 'row_start', 'col_end', 'row_end'] as const

export type ForemanAgentRow = Pick<Tables<'agents'>, (typeof AGENT_COLUMNS)[number]>
// `access` is set when the person the foreman speaks for is not an admin: a Box they only use is
// one whose coworkers they talk to but never change.
export type ForemanSpaceRow = Pick<Tables<'spaces'>, (typeof SPACE_COLUMNS)[number]> & { access?: 'use' | 'manage' }

// The board as text, handed over on every turn. Without it the agent opens each conversation with
// list_spaces then list_agents before it can answer "how many agents do I have", and the tile
// coordinates it needs to move anything are in no tool at all.
//
// What each coworker is doing is left out: written once per turn, it is stale before the turn ends
// and was wrong outright for a run the board had not swept yet. get_team_status reads it live.
//
// The rows are read once by the phase resolver, which needs the same two tables to know where the
// workspace stands, and rendered here.
//
// This block sits last in the system prompt, which is the strongest position in it, so an empty board
// has to say what the phase allows rather than what the schema allows. Offering a Box to someone who
// cannot be given create_boxes is how the foreman ends up announcing one it never made.
export function renderBoardMap(spaces: ForemanSpaceRow[], agents: ForemanAgentRow[], { canCreateBox, hiddenBoxes = 0 }: { canCreateBox: boolean; hiddenBoxes?: number }): string {
    if (!spaces.length && hiddenBoxes > 0) {
        return canCreateBox
            ? 'No Box of this workspace is open to the person you are talking to, so you see no coworker. They can still create their own Box with create_boxes and build coworkers in it; an admin can open other Boxes to them. Never mention or guess what the other Boxes hold.'
            : 'No Box of this workspace is open to the person you are talking to, so you see no coworker. Never mention or guess what the other Boxes hold.'
    }
    if (!spaces.length) {
        return canCreateBox
            ? 'This workspace has no Box yet, so it cannot hold a coworker. Lay the divisions of their company out with create_boxes, all of them in a single call, the one they will spend their week in first: it lands at the centre and the others are laid around its faces.'
            : 'This workspace has no Box yet, so it holds nothing at all: no coworker, no skill, no schedule. Nothing can be created at this stage of the conversation. Do not offer a Box, do not claim one exists, and do not describe a team as if it had been built.'
    }

    return spaces
        .map(space => {
            const inside = agents.filter(agent => agent.space_id === space.id)
            const reach = space.access === 'use' ? ' - they use its coworkers but cannot create, change or delete them' : ''
            const header = `Box "${space.name ?? 'Box'}" (id ${space.id}), cells col ${space.col_start}-${space.col_end}, row ${space.row_start}-${space.row_end}${reach}`
            if (!inside.length) return `${header}\n  (empty)`
            const lines = inside.map(agent => {
                const where = agent.col === UNPLACED_COL ? 'not placed on the board' : `col ${agent.col}, row ${agent.row}`
                const switchedOff = agent.disabled_at ? ' switched off,' : ''
                return `  - ${agent.name} (@${agent.handle ?? '?'}, id ${agent.id})${switchedOff} ${where}${agent.description ? ` - ${agent.description}` : ''}`
            })
            return `${header}\n${lines.join('\n')}`
        })
        .join('\n\n')
}

const GROUP_LABELS: Record<PermissionGroupId, string> = {
    coworkers: 'coworkers',
    conversations: 'answering what coworkers ask',
    chiefOfStaff: 'your own settings',
    boxes: 'Boxes',
    brain: 'the company brain',
    apps: 'apps',
    publishing: 'publishing',
    computers: 'computers',
    ai: 'AI providers and models',
    members: 'members',
    workspace: 'the workspace settings',
}

const listed = (labels: string[]): string => (labels.length < 2 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`)

// What the role of the person lacks, by group: a group it holds none of, then one it holds part of.
export function roleGapsNote(held: ReadonlySet<PermissionKey>): string | null {
    const none: string[] = []
    const part: string[] = []
    for (const group of PERMISSION_GROUPS) {
        const missing = group.permissions.filter(permission => !held.has(permission.key)).length
        if (missing === group.permissions.length) none.push(GROUP_LABELS[group.id])
        else if (missing > 0) part.push(GROUP_LABELS[group.id])
    }
    if (!none.length && !part.length) return null
    const lacks = [none.length ? `nothing of ${listed(none)}` : null, part.length ? `only part of ${listed(part)}` : null].filter(Boolean).join(', and ')
    return `Their role gives them ${lacks}: what it lacks is refused, so never offer it, and say an admin can change their role.`
}

// Said once under the board map when the foreman speaks for someone who does not hold every Box, or
// whose role lacks a permission.
export function reachNote({ boxesLimited, held }: { boxesLimited: boolean; held: ReadonlySet<PermissionKey> }): string | null {
    const boxes = boxesLimited ? 'The board above holds only the Boxes open to the person you are talking to. Create or change a coworker only in a Box they manage, and never mention a Box or a coworker that is not listed.' : null
    const gaps = roleGapsNote(held)
    return boxes || gaps ? [boxes, gaps].filter(Boolean).join(' ') : null
}
