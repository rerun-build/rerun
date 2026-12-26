import { z } from 'zod'

export const BRAIN_READER_BOXES_MAX = 200

// Who reads a page of the Brain: `null` is the whole workspace, otherwise the members named, the
// coworkers named, every coworker of the Boxes listed and every member who reaches one of them. Members
// are the hub's user ids and Boxes its space ids; coworkers are engine agent ids on the engine and the
// hub's ids on screen. A Box is no wall: a coworker with a shell still reads the files of the machine.
export const brainPageAccessSchema = z
    .object({
        members: z.array(z.string().min(1).max(64)).max(500),
        boxes: z.array(z.string().min(1).max(64)).max(200),
        coworkers: z.array(z.string().min(1).max(120)).max(500),
    })
    .nullable()
export type BrainPageAccess = z.infer<typeof brainPageAccessSchema>

export const brainPageAccessRequestSchema = z.object({ access: brainPageAccessSchema })

export const NOBODY_YET: NonNullable<BrainPageAccess> = { members: [], boxes: [], coworkers: [] }

export type BrainPageReaderKind = keyof NonNullable<BrainPageAccess>

// Ticks or unticks one reader; a page open to the whole workspace starts from nobody.
export function toggleBrainPageReader(access: BrainPageAccess, kind: BrainPageReaderKind, id: string): NonNullable<BrainPageAccess> {
    const base = access ?? NOBODY_YET
    const list = base[kind]
    return { ...base, [kind]: list.includes(id) ? list.filter(other => other !== id) : [...list, id] }
}

// The person a read is made for. `all`: an admin or the organization's team, who read every page.
// `boxes`: the Boxes they reach, 'all' for a role that sees every Box.
export const brainReaderPersonSchema = z.object({
    id: z.string().min(1).max(64),
    all: z.boolean(),
    boxes: z.union([z.literal('all'), z.array(z.string().min(1).max(64)).max(BRAIN_READER_BOXES_MAX)]),
})
export type BrainReaderPerson = z.infer<typeof brainReaderPersonSchema>

// Who reads, both when both are there: the coworker of a run (none for the Chief of Staff speaking for
// someone, nor for the hub) and the person behind it (none for a routine). An empty reader reads it all.
export type BrainPageReader = { coworker?: { id: string; spaceId: string | null }; person?: BrainReaderPerson }

export const EVERY_PAGE: BrainPageReader = {}

function coworkerReadsBrainPage(access: BrainPageAccess, coworker: { id: string; spaceId: string | null }): boolean {
    if (access === null) return true
    return access.coworkers.includes(coworker.id) || (coworker.spaceId !== null && access.boxes.includes(coworker.spaceId))
}

export function personReadsBrainPage(access: BrainPageAccess, person: BrainReaderPerson): boolean {
    if (access === null || person.all || access.members.includes(person.id)) return true
    const reached = person.boxes
    return access.boxes.some(box => reached === 'all' || reached.includes(box))
}

export function readsBrainPage(access: BrainPageAccess, reader: BrainPageReader): boolean {
    if (reader.coworker && !coworkerReadsBrainPage(access, reader.coworker)) return false
    return !reader.person || personReadsBrainPage(access, reader.person)
}

// What a hand-written frontmatter says: absent is the whole workspace, unreadable closes the page to
// everyone but who reads it all, never the other way round.
export function brainPageAccessOf(raw: unknown): BrainPageAccess {
    if (raw === undefined || raw === null) return null
    const parsed = brainPageAccessSchema.safeParse(raw)
    return parsed.success ? parsed.data : NOBODY_YET
}

// A member as the access of a page offers them. `reaches`: the Boxes they reach among those the person
// choosing sees, 'all' for a role that sees every Box. `readsAll`: an admin, who reads every page.
export const brainAccessMemberSchema = z.object({
    id: z.string(),
    name: z.string(),
    photo: z.string().nullable(),
    reaches: z.union([z.literal('all'), z.array(z.string())]),
    readsAll: z.boolean(),
})
export type BrainAccessMember = z.infer<typeof brainAccessMemberSchema>

export const brainAccessDirectorySchema = z.object({ members: z.array(brainAccessMemberSchema) })
export type BrainAccessDirectory = z.infer<typeof brainAccessDirectorySchema>

// Whether a member reads a page as the picker shows it.
export const memberReadsBrainPage = (access: BrainPageAccess, member: BrainAccessMember): boolean => personReadsBrainPage(access, { id: member.id, all: member.readsAll, boxes: member.reaches })
