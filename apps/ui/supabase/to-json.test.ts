import { describe, expect, it } from 'vitest'

import { toJson } from '@rerun/db/json'

type Prefs = { email: boolean; coworkers: { id: string; muted?: boolean }[] }

describe('toJson', () => {
    it('hands the value over untouched, the same reference supabase-js serializes', () => {
        const prefs: Prefs = { email: true, coworkers: [{ id: 'a' }] }
        expect(toJson(prefs)).toBe(prefs)
    })

    it('keeps what JSON.stringify writes for plain data', () => {
        const prefs: Prefs = { email: false, coworkers: [{ id: 'a', muted: true }, { id: 'b', muted: undefined }] }
        expect(JSON.parse(JSON.stringify(toJson(prefs)))).toEqual({ email: false, coworkers: [{ id: 'a', muted: true }, { id: 'b' }] })
    })

    it('takes a scalar, an array and null', () => {
        expect(toJson('text')).toBe('text')
        expect(toJson(3)).toBe(3)
        expect(toJson(false)).toBe(false)
        expect(toJson(null)).toBeNull()
        expect(toJson(['a', 1])).toEqual(['a', 1])
    })
})
