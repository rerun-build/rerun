import { describe, expect, it, vi } from 'vitest'

vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: vi.fn() }))

import { acceptableCan } from './copy-writer'

describe('acceptableCan', () => {
    it('keeps one plain sentence about the coworkers', () => {
        expect(acceptableCan('Your coworkers will read, sort and send your emails, and draft replies for you.')).toBe(true)
    })

    it('refuses a sentence that does not speak of the coworkers, runs long or carries an em dash', () => {
        expect(acceptableCan('The best email app for teams.')).toBe(false)
        expect(acceptableCan(`Your coworkers will ${'do things '.repeat(30)}`)).toBe(false)
        expect(acceptableCan('Your coworkers will read your emails — all of them.')).toBe(false)
    })
})
