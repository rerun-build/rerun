import { z } from 'zod'

import { RERUN_MODELS, RERUN_TIERS, type RerunTier } from './agent.js'
import { catalogEntryInputSchema, catalogEntrySchema, MODEL_KEY_ERRORS, modelKeyInputSchema, ORGANIZATION_CATALOG_MAX, RERUN_CATALOG_ENTRIES } from './organization-models.js'

export const AI_PROFILE_NAME_MAX = 40
// A catalogue written before the profiles holds its own models on top of the three tiers.
const AI_LEVELS_MAX = ORGANIZATION_CATALOG_MAX + RERUN_TIERS.length

// One level the coworkers of a client pick from: an entry of a catalogue, with what pays for it. `keyId` null:
// the Rerun credits, which run Rerun's own model for a tier and nothing else.
const aiLevelSchema = catalogEntrySchema.extend({ keyId: z.string().nullable() })
export type AiLevel = z.infer<typeof aiLevelSchema>

const aiLevelInputSchema = catalogEntryInputSchema.extend({ keyId: z.guid().nullable() })
export type AiLevelInput = z.infer<typeof aiLevelInputSchema>

export const aiLevelsInputSchema = z.array(aiLevelInputSchema).min(1).max(AI_LEVELS_MAX)

export const aiProfileNameSchema = z.string().trim().min(1).max(AI_PROFILE_NAME_MAX)

export const aiProfileSchema = z.object({
    id: z.string(),
    name: z.string(),
    isDefault: z.boolean().describe('The one a new workspace gets.'),
    levels: z.array(aiLevelSchema).describe('What the coworkers pick from. `keyId` null: paid with Rerun credits, on the model Rerun runs for that tier.'),
    workspaceIds: z.array(z.number().int()).describe('The workspaces on it. One with models or a key of its own is on none.'),
})
export type AiProfile = z.infer<typeof aiProfileSchema>

// Which profile a workspace is on, null while it has models or a key of its own.
export const workspaceAiProfileSchema = z.object({ id: z.string(), name: z.string() }).nullable()

export const organizationModelKeySchema = z.object({
    id: z.string(),
    name: z.string(),
    hint: z.string().describe('The last 4 characters of the key.'),
    error: z.enum(MODEL_KEY_ERRORS).nullable().describe('Why OpenRouter refused it on its last call, null while it works.'),
    profileIds: z.array(z.string()).describe('The AI profiles with a level it pays for.'),
})
export type OrganizationModelKey = z.infer<typeof organizationModelKeySchema>

export const createModelKeySchema = z.object({ name: aiProfileNameSchema, key: modelKeyInputSchema })
export type CreateModelKey = z.infer<typeof createModelKeySchema>

export const updateModelKeySchema = z.object({ name: aiProfileNameSchema.optional(), key: modelKeyInputSchema.optional() })
export type UpdateModelKey = z.infer<typeof updateModelKeySchema>

const tierOfLevel = (level: { id: string; tier?: RerunTier | null }): RerunTier | null => RERUN_TIERS.find(tier => RERUN_MODELS[tier] === level.id || tier === level.tier) ?? null

// The order is the one sent. A tier is known by its alias, the id coworkers are pinned on, and each id is kept
// once. A level that names neither a tier nor a model runs nothing: it is left out.
export function normalizeLevels(levels: readonly AiLevelInput[]): AiLevel[] {
    const seen = new Set<string>()
    return levels.flatMap(level => {
        const tier = tierOfLevel(level)
        const id = tier ? RERUN_MODELS[tier] : level.id
        if (seen.has(id) || (!tier && !level.model)) return []
        seen.add(id)
        return [{ id, name: level.name, description: level.description, model: level.model, contextLength: level.model ? (level.contextLength ?? null) : null, tier, keyId: level.keyId }]
    })
}

// Read leniently: a level that no longer parses is dropped, never the whole profile.
export function readLevels(stored: unknown): AiLevel[] {
    if (!Array.isArray(stored)) return []
    return normalizeLevels(
        stored.flatMap(level => {
            const parsed = aiLevelSchema.safeParse(level)
            return parsed.success ? [parsed.data] : []
        }),
    )
}

export const RERUN_LEVELS: AiLevel[] = RERUN_CATALOG_ENTRIES.map(entry => ({ ...entry, keyId: null }))

// What the levels run for a client with no key of its own. The credits only run the tiers, on Rerun's models: a
// model of the organization kept from a time its key paid waits there until one does again.
export function runnableLevels(levels: readonly AiLevel[], keyIds: ReadonlySet<string>): AiLevel[] {
    const runnable = levels.flatMap(level => {
        if (level.keyId !== null && keyIds.has(level.keyId)) return [level]
        return level.tier ? [{ ...level, model: null, contextLength: null, keyId: null }] : []
    })
    return runnable.length ? runnable : RERUN_LEVELS
}
