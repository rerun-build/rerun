import { TEMPLATE_CATEGORIES } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { intakeBoxes } from './intake'

describe('intakeBoxes', () => {
    it('draws three to five divisions for every industry, the label a jsonb column can hold included', () => {
        for (const category of TEMPLATE_CATEGORIES) {
            const boxes = intakeBoxes(category)
            expect(boxes.length).toBeGreaterThanOrEqual(3)
            expect(boxes.length).toBeLessThanOrEqual(5)
        }
    })

    it('falls back on the universal divisions rather than on nothing', () => {
        expect(intakeBoxes(null)).toEqual(intakeBoxes('other'))
        expect(intakeBoxes('bakery')).toEqual(intakeBoxes(undefined))
        expect(intakeBoxes('bakery').length).toBe(5)
    })
})

