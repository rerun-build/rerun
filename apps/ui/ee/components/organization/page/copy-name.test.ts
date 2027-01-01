import { describe, expect, it } from 'vitest'

import { freeCopyName } from './copy-name'

const say = (name: string, count: number) => (count === 1 ? `${name} copy` : `${name} copy ${count}`)

describe('the name of a copy', () => {
    it('is the first one nothing else has, whatever its case', () => {
        expect(freeCopyName('Clinics', ['Clinics'], 40, say)).toBe('Clinics copy')
        expect(freeCopyName('Clinics', ['Clinics', 'clinics COPY', 'Clinics copy 2'], 40, say)).toBe('Clinics copy 3')
    })

    it('fits where a name is saved', () => {
        const long = 'x'.repeat(40)
        const first = freeCopyName(long, [long], 40, say)
        expect(first).toHaveLength(40)
        expect(freeCopyName(long, [long, first], 40, say)).toMatch(/copy 2$/)
        expect(freeCopyName(long, [long, first], 40, say)).toHaveLength(40)
    })
})
