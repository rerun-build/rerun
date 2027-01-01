import { RERUN_LEVELS, RERUN_MODELS, type AiLevel, type OpenRouterModel } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { draftsOf, freeTiers, isComplete, levelOf, newDraft, withModel, withSource, withTier } from './level-draft'

const textOf = (level: AiLevel) => ({ name: level.name ?? level.tier ?? level.id, description: level.description ?? (level.tier ? `${level.tier} line` : '') })
const model = (id: string, name: string): OpenRouterModel => ({ id, name, contextLength: 262_144, inputUsdPerMillion: 1, outputUsdPerMillion: 2 })
const KIMI = model('moonshotai/kimi-k2', 'MoonshotAI: Kimi K2')
const [FAST, BALANCED, SMART] = RERUN_LEVELS

describe('a row added to a profile', () => {
    it('takes the first level of the credits no other row holds', () => {
        const drafts = draftsOf([FAST, SMART], textOf, true)
        expect(freeTiers(drafts)).toEqual(['balanced'])
        expect(newDraft(drafts, ['k'], textOf)?.level).toMatchObject({ id: RERUN_MODELS.balanced, keyId: null })
    })

    it('is on a key once the credits have none left, and asks for one without', () => {
        const drafts = draftsOf(RERUN_LEVELS, textOf, true)
        expect(newDraft(drafts, [], textOf)).toBeNull()
        const added = newDraft(drafts, ['k'], textOf)!
        expect(added.level).toMatchObject({ keyId: 'k', tier: null, model: null })
        expect(isComplete(added)).toBe(false)
    })
})

describe('the model of a row', () => {
    it('names a new level, under an id no other row has', () => {
        const drafts = draftsOf(RERUN_LEVELS, textOf, true)
        const first = withModel(newDraft(drafts, ['k'], textOf)!, KIMI, drafts, textOf)
        expect(first).toMatchObject({ name: 'Kimi K2', level: { id: 'kimi-k2', model: 'moonshotai/kimi-k2', keyId: 'k' } })
        expect(isComplete(first)).toBe(true)

        const second = withModel(newDraft([...drafts, first], ['k'], textOf)!, KIMI, [...drafts, first], textOf)
        expect(second.level.id).toBe('kimi-k2-2')
    })

    it('changes under a level coworkers are set on, which keeps its id and its name', () => {
        const [saved] = draftsOf([{ ...FAST, id: 'long-files', tier: null, name: 'Long files', model: 'old/model', keyId: 'k' }], textOf, true)
        expect(withModel(saved, KIMI, [saved], textOf)).toMatchObject({ name: 'Long files', level: { id: 'long-files', model: 'moonshotai/kimi-k2' } })
    })

    it('goes back to the built-in one, still on the key', () => {
        const [smart] = draftsOf([{ ...SMART, model: 'openai/gpt-x', contextLength: 1, keyId: 'k' }], textOf, true)
        expect(withModel(smart, null, [smart], textOf).level).toEqual({ ...SMART, keyId: 'k' })
    })
})

describe('what pays for a row', () => {
    it('keeps the tier when it moves between the credits and a key, and drops the model the credits do not run', () => {
        const [smart] = draftsOf([SMART], textOf, true)
        const onKey = withModel(withSource(smart, 'k', [smart], textOf), KIMI, [smart], textOf)
        expect(onKey.level).toMatchObject({ id: RERUN_MODELS.smart, tier: 'smart', keyId: 'k', model: 'moonshotai/kimi-k2' })
        expect(withSource(onKey, null, [onKey], textOf).level).toEqual(SMART)
    })

    it('puts a model of its own on a level of the credits, and leaves it alone when none is free', () => {
        const [fast, own] = draftsOf([FAST, { ...FAST, id: 'kimi', tier: null, name: 'Kimi', model: KIMI.id, keyId: 'k' }], textOf, true)
        expect(withSource(own, null, [fast, own], textOf)).toMatchObject({ name: 'balanced', level: { id: RERUN_MODELS.balanced, keyId: null } })

        const full = [...draftsOf(RERUN_LEVELS, textOf, true), own]
        expect(withSource(own, null, full, textOf)).toBe(own)
    })

    it('takes the words of the level picked, except the ones the person typed', () => {
        const [fast] = draftsOf([FAST], textOf, false)
        expect(withTier(fast, 'smart', textOf)).toMatchObject({ name: 'smart', description: 'smart line' })
        expect(withTier({ ...fast, name: 'Deep' }, 'smart', textOf)).toMatchObject({ name: 'Deep', description: 'smart line' })
    })
})

describe('levelOf', () => {
    // Rerun's own words stay in the language of each reader: written down, they would freeze in the agency's.
    it('sends only the words that were changed', () => {
        const [balanced] = draftsOf([BALANCED], textOf, true)
        expect(levelOf(balanced, textOf)).toMatchObject({ name: null, description: null })
        expect(levelOf({ ...balanced, name: ' Everyday ' }, textOf)).toMatchObject({ name: 'Everyday', description: null })
    })
})
