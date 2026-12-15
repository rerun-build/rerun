import { z } from 'zod'

export const MAX_SKILL_REFERENCE_FILES = 200
export const MAX_SKILL_FILE_BYTES = 10 * 1024 * 1024
export const MAX_SKILL_FOLDER_BYTES = 50 * 1024 * 1024

export const skillSchema = z.object({
    slug: z.string(),
    name: z.string(),
    description: z.string().default(''),
    body: z.string().default(''),
    files: z.array(z.string()).default([]),
})
export type Skill = z.infer<typeof skillSchema>

export const skillFilePayloadSchema = z.object({
    path: z.string().min(1),
    content: z.string(),
})
export type SkillFilePayload = z.infer<typeof skillFilePayloadSchema>

export const skillsListSchema = z.object({ skills: z.array(skillSchema) })

// The shelf the composer's `/` menu offers: no body, no file list.
export const skillSummarySchema = skillSchema.pick({ slug: true, name: true, description: true })
export type SkillSummary = z.infer<typeof skillSummarySchema>
export const skillSummariesViewSchema = z.object({ skills: z.array(skillSummarySchema) })
export type SkillSummariesView = z.infer<typeof skillSummariesViewSchema>

// A skill installed by a connector is the connector's, not the agent's: rewriting it is lost at
// the next install, and deleting it leaves the connector's footprint pointing at nothing.
export function connectorSkillReadOnlyError(slug: string, service: string): string {
    return `Skill "${slug}" belongs to the ${service} app and is read-only. Reconfigure or reinstall that app to change it, or create a skill of your own instead.`
}

// Who uses a skill of the Brain: `null` is the whole workspace (every skill put there before the
// audience existed), otherwise the coworkers named and every coworker of the Boxes listed. On the
// engine, coworkers are engine agent ids and Boxes are the hub's space ids.
export const brainSkillAudienceSchema = z
    .object({ boxes: z.array(z.string().min(1).max(64)).max(200), coworkers: z.array(z.string().min(1).max(120)).max(500) })
    .nullable()
export type BrainSkillAudience = z.infer<typeof brainSkillAudienceSchema>

// The coworkers an admin let change what a skill of the Brain says (its body, description and files),
// never who uses it nor whether it stays: engine agent ids on the engine, the hub's ids on screen.
const brainSkillEditorsSchema = z.array(z.string().min(1).max(120)).max(500)

// A skill of the Brain: used by the coworkers of its audience, who read it, and written only by its
// editors. `author` follows the Brain's pages (`user:<email>`, `agent:<handle>`), `addedAt` is when it
// entered the Brain, `updatedAt` its last change. An engine older than the audience sends none: the
// whole workspace; one older than the editors sends none: no coworker writes it.
export const brainSkillSchema = skillSchema.extend({
    author: z.string().nullable(),
    addedAt: z.string(),
    updatedAt: z.string(),
    audience: brainSkillAudienceSchema.default(null),
    editors: brainSkillEditorsSchema.default([]),
})
export type BrainSkill = z.infer<typeof brainSkillSchema>
export const brainSkillsListSchema = z.object({ skills: z.array(brainSkillSchema) })

const brainSkillAuthorSchema = z.string().min(1).max(120)

export const brainSkillCreateSchema = z.object({
    name: z.string().trim().min(1).max(120),
    description: z.string().default(''),
    body: z.string().trim().min(1),
    author: brainSkillAuthorSchema,
})
export type BrainSkillCreate = z.input<typeof brainSkillCreateSchema>

export const brainSkillUpdateSchema = z.object({ description: z.string().optional(), body: z.string().trim().min(1).optional() })
export type BrainSkillUpdate = z.infer<typeof brainSkillUpdateSchema>

// Moves a coworker's own skill into the Brain: it leaves the coworker, who then reads the Brain's. With
// no audience it goes to the whole workspace; a list always keeps the coworker it came from.
export const brainSkillShareSchema = z.object({
    agentId: z.string().min(1),
    slug: z.string().min(1),
    author: brainSkillAuthorSchema,
    audience: brainSkillAudienceSchema.optional(),
})

export const brainSkillAudienceUpdateSchema = z.object({ audience: brainSkillAudienceSchema })

export const brainSkillEditorsUpdateSchema = z.object({ editors: brainSkillEditorsSchema })

export function brainSkillReadOnlyError(slug: string): string {
    return `Skill "${slug}" is shared from the Brain and is read-only here. Ask a person to change it in the Brain or to let you edit it, or create a skill of your own under another name.`
}
