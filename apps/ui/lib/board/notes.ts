import type { Tables } from '@/app/api/database.types'

export type BoardNote = Pick<Tables<'board_notes'>, 'id' | 'body' | 'x' | 'y' | 'updated_at'>

export const BOARD_NOTE_COLUMNS = ['id', 'body', 'x', 'y', 'updated_at'] as const

export const NOTE_SIZE = 144

export const NOTE_MAX_LENGTH = 2000

export type ScreenPoint = { x: number; y: number }

export function noteCenteredAt(screenCenter: ScreenPoint, worldOrigin: ScreenPoint, zoom: number): { x: number; y: number } {
    const safeZoom = zoom > 0 ? zoom : 1
    return {
        x: Math.round((screenCenter.x - worldOrigin.x) / safeZoom - NOTE_SIZE / 2),
        y: Math.round((screenCenter.y - worldOrigin.y) / safeZoom - NOTE_SIZE / 2),
    }
}

export function upsertNote(notes: BoardNote[], note: BoardNote): BoardNote[] {
    const index = notes.findIndex(existing => existing.id === note.id)
    if (index === -1) return [...notes, note]
    if (notes[index].updated_at > note.updated_at) return notes
    const next = notes.slice()
    next[index] = note
    return next
}
