import { describe, expect, it } from 'vitest'

import { creditSoldServiceSlugs, getManagedProvider } from '@/lib/managed/registry'

describe('creditSoldServiceSlugs', () => {
    it('lists the catalogue row of every provider sold on the credit', () => {
        expect(creditSoldServiceSlugs()).toEqual(['x'])
        expect(getManagedProvider('x')?.pricing).toBeDefined()
    })
})
