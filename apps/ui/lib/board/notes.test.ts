import { describe, expect, it } from 'vitest'
import { NOTE_SIZE, noteCenteredAt, upsertNote, type BoardNote } from './notes'

const note = (id: string, updated_at: string, body = ''): BoardNote => ({ id, body, x: 0, y: 0, updated_at })

describe('noteCenteredAt', () => {
    it('centres the note on the screen point at zoom 1', () => {
        expect(noteCenteredAt({ x: 500, y: 400 }, { x: 100, y: 100 }, 1)).toEqual({ x: 400 - NOTE_SIZE / 2, y: 300 - NOTE_SIZE / 2 })
    })

    it('divides the distance by the zoom', () => {
        expect(noteCenteredAt({ x: 300, y: 300 }, { x: 100, y: 100 }, 2)).toEqual({ x: 100 - NOTE_SIZE / 2, y: 100 - NOTE_SIZE / 2 })
    })

    it('treats a zero zoom as 1', () => {
        expect(noteCenteredAt({ x: 100, y: 100 }, { x: 0, y: 0 }, 0)).toEqual({ x: 100 - NOTE_SIZE / 2, y: 100 - NOTE_SIZE / 2 })
    })
})

describe('upsertNote', () => {
    it('adds a note it does not hold', () => {
        expect(upsertNote([note('a', '1')], note('b', '1')).map(n => n.id)).toEqual(['a', 'b'])
    })

    it('replaces a note with a newer version', () => {
        expect(upsertNote([note('a', '1', 'old')], note('a', '2', 'new'))[0].body).toBe('new')
    })

    it('keeps the local note when the incoming one is older', () => {
        const notes = [note('a', '2', 'local')]
        expect(upsertNote(notes, note('a', '1', 'stale'))).toBe(notes)
    })
})
