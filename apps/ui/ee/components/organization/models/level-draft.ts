import { RERUN_LEVELS, RERUN_TIERS, type AiLevel, type AiLevelInput, type OpenRouterModel, type RerunTier } from '@rerun/contracts'

import { catalogEntryOf } from '../model-catalog'

type LevelText = { name: string; description: string }
type LevelTextOf = (level: AiLevel) => LevelText

// `saved`: coworkers may already be set on its id, which a new model then keeps.
export type LevelDraft = LevelText & { row: number; level: AiLevel; saved: boolean }

let rows = 0

const draftOf = (level: AiLevel, textOf: LevelTextOf, saved: boolean): LevelDraft => ({ row: ++rows, level, saved, ...textOf(level) })

export const draftsOf = (levels: readonly AiLevel[], textOf: LevelTextOf, saved: boolean): LevelDraft[] => levels.map(level => draftOf(level, textOf, saved))

const NO_MODEL: AiLevel = { id: '', name: null, description: null, model: null, contextLength: null, tier: null, keyId: null }

const creditLevel = (tier: RerunTier): AiLevel => RERUN_LEVELS.find(level => level.tier === tier)!

// The credits run each of Rerun's levels once in a profile: the ones no other row holds.
export const freeTiers = (drafts: readonly LevelDraft[], own?: LevelDraft): RerunTier[] => RERUN_TIERS.filter(tier => !drafts.some(draft => draft.row !== own?.row && draft.level.tier === tier))

// A new row takes the first free level of the credits, else a model of a key. Null: a key has to be added first.
export function newDraft(drafts: readonly LevelDraft[], keyIds: readonly string[], textOf: LevelTextOf): LevelDraft | null {
    const [tier] = freeTiers(drafts)
    if (tier) return draftOf(creditLevel(tier), textOf, false)
    if (!keyIds.length) return null
    return { ...draftOf({ ...NO_MODEL, keyId: keyIds[0] }, textOf, false), name: '' }
}

// The words the person typed stay; the ones a level came with give way to those of the next.
const withLevel = (draft: LevelDraft, level: AiLevel, textOf: LevelTextOf): LevelDraft => {
    const before = textOf(draft.level)
    const after = textOf(level)
    return {
        ...draft,
        level,
        name: draft.name.trim() && draft.name !== before.name ? draft.name : after.name,
        description: draft.description.trim() && draft.description !== before.description ? draft.description : after.description,
    }
}

// `keyId` null: the Rerun credits, which run Rerun's own model.
export function withSource(draft: LevelDraft, keyId: string | null, drafts: readonly LevelDraft[], textOf: LevelTextOf): LevelDraft {
    if (keyId !== null) return { ...draft, level: { ...draft.level, keyId } }
    if (draft.level.tier) return { ...draft, level: { ...draft.level, model: null, contextLength: null, keyId: null } }
    const [tier] = freeTiers(drafts, draft)
    return tier ? withLevel({ ...draft, saved: false }, creditLevel(tier), textOf) : draft
}

export const withTier = (draft: LevelDraft, tier: RerunTier, textOf: LevelTextOf): LevelDraft => (tier === draft.level.tier ? draft : withLevel({ ...draft, saved: false }, creditLevel(tier), textOf))

// `model` null: back to the one Rerun runs for that level, still on the key.
export function withModel(draft: LevelDraft, model: OpenRouterModel | null, drafts: readonly LevelDraft[], textOf: LevelTextOf): LevelDraft {
    if (model === null || draft.level.tier || draft.saved) return { ...draft, level: { ...draft.level, model: model?.id ?? null, contextLength: model?.contextLength ?? null } }
    const others = drafts.filter(other => other.row !== draft.row).map(other => other.level)
    return withLevel(draft, { ...catalogEntryOf(model, others), keyId: draft.level.keyId }, textOf)
}

export const isComplete = ({ level, name }: LevelDraft): boolean => !!level.tier || (!!level.model && !!name.trim())

// A word left as the level had it is not the agency's: Rerun's own stay in the language of each reader.
export function levelOf({ level, name, description }: LevelDraft, textOf: LevelTextOf): AiLevelInput {
    const shown = textOf(level)
    const said = (typed: string, before: string, stored: string | null) => (typed.trim() === before ? stored : typed.trim() || null)
    return { ...level, name: said(name, shown.name, level.name), description: said(description, shown.description, level.description) }
}
