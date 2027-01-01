import { RERUN_CATALOG_ENTRIES, RERUN_LEVELS, RERUN_MODELS, type AiLevel } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { allowedEntries, defaultEntry, everyLevelOnKey, isModelAllowed, nearestLevel, routeModel, someLevelOnKey, withoutCreditLevels, type WorkspaceModelPlan } from './workspace-model-route'

const KIMI = { id: 'kimi', name: 'Kimi', description: null, model: 'moonshotai/kimi-k2', contextLength: 262_144, tier: null }
const CATALOG = [...RERUN_CATALOG_ENTRIES, KIMI]
const settings = (allowed: string[] | null, defaultModel: string | null = null) => ({ allowed, defaultModel, monthlyCapUsd: null })

describe('allowedEntries', () => {
    it('keeps the allowed models of the catalogue, in its order', () => {
        expect(allowedEntries({ catalog: CATALOG, settings: settings(['kimi', RERUN_MODELS.fast, 'gone']) }).map(entry => entry.id)).toEqual([RERUN_MODELS.fast, 'kimi'])
    })

    // The organization took Kimi off its catalogue, or the workspace lost its key: never nothing to run.
    it('offers the whole catalogue once none of the allowed models is left', () => {
        expect(allowedEntries({ catalog: RERUN_CATALOG_ENTRIES, settings: settings(['kimi']) })).toEqual(RERUN_CATALOG_ENTRIES)
        expect(routeModel({ catalog: RERUN_CATALOG_ENTRIES, settings: settings(['kimi']) }, RERUN_MODELS.balanced)).toEqual({ entry: RERUN_CATALOG_ENTRIES[1] })
    })
})

describe('defaultEntry', () => {
    it('is the one named while it stays allowed, then Balanced, then the first allowed', () => {
        expect(defaultEntry({ catalog: CATALOG, settings: settings(null, 'kimi') })?.id).toBe('kimi')
        expect(defaultEntry({ catalog: CATALOG, settings: settings(null) })?.id).toBe(RERUN_MODELS.balanced)
        expect(defaultEntry({ catalog: CATALOG, settings: settings([RERUN_MODELS.smart, 'kimi']) })?.id).toBe(RERUN_MODELS.smart)
    })
})

describe('routeModel', () => {
    it('refuses a model the workspace is not allowed, and reads an unknown id as a tier', () => {
        expect(routeModel({ catalog: CATALOG, settings: settings([RERUN_MODELS.fast]) }, 'kimi')).toEqual({ refused: 'not_allowed' })
        expect(routeModel({ catalog: CATALOG, settings: null }, 'openai/old-balanced-id')).toEqual({ entry: RERUN_CATALOG_ENTRIES[1] })
    })
})

const [FAST, BALANCED, SMART] = RERUN_CATALOG_ENTRIES
const GLM = { ...KIMI, id: 'glm', name: 'GLM', model: 'z-ai/glm-4.6' }

describe('nearestLevel', () => {
    it.each([
        ['the only tier left', [SMART, KIMI], 'fast', RERUN_MODELS.smart],
        ['the closest of two', [BALANCED, SMART], 'fast', RERUN_MODELS.balanced],
        ['the lighter of two as close', [SMART, FAST], 'balanced', RERUN_MODELS.fast],
        ['the first of its own levels for Fast', [KIMI, GLM], 'fast', 'kimi'],
        ['the last of its own levels for Smart', [KIMI, GLM], 'smart', 'glm'],
    ] as const)('is %s', (_, levels, tier, expected) => {
        expect(nearestLevel(levels, tier)?.id).toBe(expected)
    })
})

describe('a coworker set on a tier its profile left out', () => {
    it('runs on the nearest level it is allowed, never a refusal', () => {
        expect(routeModel({ catalog: [FAST, KIMI], settings: null }, RERUN_MODELS.smart)).toEqual({ entry: FAST })
        expect(routeModel({ catalog: [FAST, SMART, KIMI], settings: settings(['kimi']) }, RERUN_MODELS.balanced)).toEqual({ entry: KIMI })
    })

    it('may be pinned on it, not on a model nobody offers nor on a level its client is held off', () => {
        expect(isModelAllowed({ catalog: [FAST], settings: null }, RERUN_MODELS.smart)).toBe(true)
        expect(isModelAllowed({ catalog: [FAST], settings: null }, 'kimi')).toBe(false)
        expect(isModelAllowed({ catalog: [FAST, SMART], settings: settings([RERUN_MODELS.fast]) }, RERUN_MODELS.smart)).toBe(false)
    })
})

describe('what pays for the levels', () => {
    const kimi: AiLevel = { ...KIMI, keyId: 'k' }
    const plan = (catalog: AiLevel[], allowed: string[] | null = null): WorkspaceModelPlan => ({ organizationId: 'org', catalog, keys: {}, settings: allowed && settings(allowed), capMicros: null })

    it('reads the levels the client is offered, not the ones it is held off', () => {
        expect(everyLevelOnKey(plan([RERUN_LEVELS[0], kimi]))).toBe(false)
        expect(everyLevelOnKey(plan([RERUN_LEVELS[0], kimi], ['kimi']))).toBe(true)
        expect(someLevelOnKey(plan([RERUN_LEVELS[0], kimi], [RERUN_MODELS.fast]))).toBe(false)
    })

    it('leaves out the levels on the credits once those are closed, only where a key pays for others', () => {
        expect(withoutCreditLevels(plan([RERUN_LEVELS[0], kimi])).catalog).toEqual([kimi])
        const onCredits = plan(RERUN_LEVELS)
        expect(withoutCreditLevels(onCredits)).toBe(onCredits)
    })
})
