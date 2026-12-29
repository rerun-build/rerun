import type { ShareTeamFlow, TeamBox } from './useShareTeamFlow'

export function startingWith(boxes: TeamBox[], boxId: string): TeamBox[] {
    return [...boxes.filter(box => box.id === boxId), ...boxes.filter(box => box.id !== boxId)]
}

export function pickedState(box: TeamBox, flow: ShareTeamFlow): boolean | 'indeterminate' {
    const on = box.members.filter(member => flow.isPicked(member.id)).length
    if (on === 0) return false
    return on === box.members.length ? true : 'indeterminate'
}

export function matching(boxes: TeamBox[], query: string): TeamBox[] {
    const needle = query.trim().toLowerCase()
    if (!needle) return boxes
    return boxes.map(box => ({ ...box, members: box.members.filter(member => `${member.name} ${member.description}`.toLowerCase().includes(needle)) })).filter(box => box.members.length > 0)
}
