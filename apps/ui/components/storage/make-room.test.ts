import type { StorageItem, StoragePlace } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { makeRoomSuggestions } from './make-room'

const GB = 1024 ** 3
const NOW = Date.parse('2026-12-20T12:00:00.000Z')

const item = (path: string, bytes: number, modifiedAt: string, action: StorageItem['action'] = 'delete'): StorageItem => ({ path, bytes, modifiedAt, folder: false, action, ref: { root: 'agent', agentId: 'ada', path } })
const place = (id: string, grewBytes: number, largest: StorageItem[], clearable = false): StoragePlace => ({ id, kind: clearable ? 'caches' : 'coworker', bytes: largest.reduce((sum, entry) => sum + entry.bytes, 0), grewBytes, largest, clearable })
const storage = (places: StoragePlace[]) => ({ diskBytes: 80 * GB, usedBytes: 50 * GB, measuredAt: '2026-12-20T11:00:00.000Z', places }) as never

describe('makeRoomSuggestions', () => {
    it('points at a place that grew a lot this week and at the files nobody touched for a month, biggest first', () => {
        const recent = item('renders/today.mp4', 2 * GB, '2026-12-19T10:00:00.000Z')
        const old = item('exports/2026-10.zip', 3 * GB, '2026-10-01T10:00:00.000Z')
        const suggestions = makeRoomSuggestions(storage([place('ada', 2 * GB, [recent]), place('ben', 0, [old])]), NOW)
        expect(suggestions.map(suggestion => [suggestion.kind, suggestion.bytes])).toEqual([
            ['forgotten', 3 * GB],
            ['grew', 2 * GB],
        ])
    })

    it('leaves what the coworkers installed to the Chief of Staff', () => {
        const home = { ...place('home', 4 * GB, [{ ...item('~/.local/torch/', 4 * GB, '2026-10-01T10:00:00.000Z', null), ref: null }]), kind: 'home' as const }
        expect(makeRoomSuggestions(storage([home]), NOW)).toEqual([])
    })

    it('leaves the caches, a small growth and what cannot be deleted out', () => {
        const kept = item('cache/pip', 5 * GB, '2026-09-01T10:00:00.000Z', 'clear')
        const suggestions = makeRoomSuggestions(storage([place('caches', 4 * GB, [kept], true), place('ada', 0.5 * GB, [item('a.txt', GB, '2026-12-19T10:00:00.000Z')])]), NOW)
        expect(suggestions).toEqual([])
    })
})
