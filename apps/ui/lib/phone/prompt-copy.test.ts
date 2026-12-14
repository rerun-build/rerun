import { describe, expect, it } from 'vitest'
import { phoneCopyArm } from './prompt-copy'

describe('phoneCopyArm', () => {
    it('keeps an account in the same arm', () => {
        expect(phoneCopyArm('3f2a8c1e-0000-4000-8000-000000000001')).toBe(phoneCopyArm('3f2a8c1e-0000-4000-8000-000000000001'))
    })

    it('splits accounts close to half and half', () => {
        const ids = Array.from({ length: 2000 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`)
        const unblock = ids.filter(id => phoneCopyArm(id) === 'unblock').length
        expect(unblock / ids.length).toBeGreaterThan(0.45)
        expect(unblock / ids.length).toBeLessThan(0.55)
    })
})
