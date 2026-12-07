import { RERUN_CATALOG_ENTRIES, RERUN_MODELS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { allowedEntries, defaultEntry, routeModel } from './workspace-model-route'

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
