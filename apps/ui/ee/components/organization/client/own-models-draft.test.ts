import { RERUN_CATALOG_ENTRIES } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { draftOf, isInvalidCap, settingsOf, startingDraft, withAllowed } from './own-models-draft'

const [fast, balanced, smart] = RERUN_CATALOG_ENTRIES.map(({ id }) => id)

describe('the own models of a client', () => {
    it('follows its profile without settings, and starts on every level and the shared cap', () => {
        expect(draftOf(null, RERUN_CATALOG_ENTRIES)).toBeNull()
        const draft = startingDraft(RERUN_CATALOG_ENTRIES, 50)
        expect(draft).toEqual({ allowed: [fast, balanced, smart], defaultModel: balanced, cap: '50' })
        expect(settingsOf(draft, RERUN_CATALOG_ENTRIES)).toEqual({ allowed: null, defaultModel: balanced, monthlyCapUsd: 50 })
    })

    it('leaves out a level the catalogue lost', () => {
        expect(draftOf({ allowed: [fast, 'gone'], defaultModel: 'gone', monthlyCapUsd: null }, RERUN_CATALOG_ENTRIES)).toEqual({ allowed: [fast], defaultModel: fast, cap: '' })
    })

    it('moves the default to the first level left when its own is taken out', () => {
        const draft = startingDraft(RERUN_CATALOG_ENTRIES, null)
        expect(withAllowed(draft, [fast, smart]).defaultModel).toBe(fast)
        expect(withAllowed(draft, [balanced, smart]).defaultModel).toBe(balanced)
        expect(withAllowed(draft, []).defaultModel).toBeNull()
    })

    it.each([
        ['', false],
        ['12.5', false],
        ['0', true],
        ['-3', true],
        ['ten', true],
    ])('reads a cap typed as "%s"', (cap, invalid) => {
        expect(isInvalidCap({ allowed: [fast], defaultModel: fast, cap })).toBe(invalid)
    })
})
