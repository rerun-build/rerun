import type { BrainSkillAudience } from '@rerun/contracts'

// Who uses a skill of the Brain, in the hub's ids (Box = space id, coworker = agent id): `null` is the
// whole workspace. The engine keeps the same shape with its own agent ids.
export type SkillAudience = BrainSkillAudience
export type AudienceMember = { id: string; spaceId: string }
export type AudienceReason = 'everyone' | 'box' | 'named'

const EMPTY = { boxes: [] as string[], coworkers: [] as string[] }

export function reasonOf(audience: SkillAudience, coworker: AudienceMember): AudienceReason | null {
    if (!audience) return 'everyone'
    if (audience.boxes.includes(coworker.spaceId)) return 'box'
    if (audience.coworkers.includes(coworker.id)) return 'named'
    return null
}

export const usesSkill = (audience: SkillAudience, coworker: AudienceMember): boolean => reasonOf(audience, coworker) !== null

export function toggleCoworker(audience: SkillAudience, coworkerId: string): NonNullable<SkillAudience> {
    const base = audience ?? EMPTY
    const coworkers = base.coworkers.includes(coworkerId) ? base.coworkers.filter(id => id !== coworkerId) : [...base.coworkers, coworkerId]
    return { boxes: base.boxes, coworkers }
}

// Picking a whole Box folds the coworkers of that Box named one by one into it, except the one a share
// cannot drop, which stays named when the Box is unticked.
export function toggleBox(audience: SkillAudience, boxId: string, coworkers: AudienceMember[], locked?: string): NonNullable<SkillAudience> {
    const base = audience ?? EMPTY
    if (base.boxes.includes(boxId)) return { boxes: base.boxes.filter(id => id !== boxId), coworkers: base.coworkers }
    const inside = new Set(coworkers.filter(coworker => coworker.spaceId === boxId && coworker.id !== locked).map(coworker => coworker.id))
    return { boxes: [...base.boxes, boxId], coworkers: base.coworkers.filter(id => !inside.has(id)) }
}

// The whole workspace, or back to the coworkers a share cannot drop.
export function toggleEveryone(audience: SkillAudience, locked?: string): SkillAudience {
    return audience ? null : { boxes: [], coworkers: locked ? [locked] : [] }
}

export function membersOf<T extends AudienceMember>(audience: SkillAudience, coworkers: T[]): T[] {
    return coworkers.filter(coworker => usesSkill(audience, coworker))
}

// A person who cannot see some Boxes or coworkers saves an audience without them: the ones they could
// not see stay as they were.
export function keepHidden(current: SkillAudience, next: SkillAudience, visible: { boxes: ReadonlySet<string>; coworkers: ReadonlySet<string> }): SkillAudience {
    if (!next || !current) return next
    const boxes = [...next.boxes, ...current.boxes.filter(id => !visible.boxes.has(id) && !next.boxes.includes(id))]
    const coworkers = [...next.coworkers, ...current.coworkers.filter(id => !visible.coworkers.has(id) && !next.coworkers.includes(id))]
    return { boxes, coworkers }
}

// Engine and hub name a coworker differently: an id without a match (a coworker deleted since, one on
// no engine yet) is left out.
export function mapCoworkerIds(coworkers: string[], ids: ReadonlyMap<string, string>): string[] {
    return coworkers.flatMap(id => (ids.has(id) ? [ids.get(id) as string] : []))
}

export function mapAudienceCoworkers(audience: SkillAudience, ids: ReadonlyMap<string, string>): SkillAudience {
    if (!audience) return null
    return { boxes: audience.boxes, coworkers: mapCoworkerIds(audience.coworkers, ids) }
}
