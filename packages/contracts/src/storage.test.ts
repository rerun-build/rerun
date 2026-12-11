import { describe, expect, it } from 'vitest'

import { freedSettled, shownStorage, storageKindTotals, targetRefs, withoutFreed, type MachineStorage, type StorageItem, type StoragePlace } from './storage.js'

const item = (path: string, bytes: number, agentId = 'ada'): StorageItem => ({ path, bytes, modifiedAt: '2026-12-10T09:00:00.000Z', folder: false, action: 'delete', ref: { root: 'agent', agentId, path } })
const place = (id: string, kind: StoragePlace['kind'], bytes: number, largest: StorageItem[] = [], clearable = false): StoragePlace => ({ id, kind, bytes, grewBytes: 0, largest, clearable })

const storage: MachineStorage = {
    diskBytes: 1000,
    usedBytes: 900,
    measuredAt: '2026-12-11T09:00:00.000Z',
    places: [place('system', 'system', 400), place('coworker:ada', 'coworker', 300, [item('leads.csv', 100)]), place('caches', 'caches', 150, [], true), place('logs', 'logs', 50, [], true)],
}

describe('the storage of a machine', () => {
    it('sorts the kinds by size and keeps the system last', () => {
        expect(storageKindTotals(storage).map(total => total.kind)).toEqual(['coworker', 'caches', 'logs', 'system'])
    })

    it('frees a place through its own ref, and nothing for one that cannot be cleared', () => {
        expect(targetRefs({ kind: 'place', place: storage.places[2]! })).toEqual([{ root: 'caches' }])
        expect(targetRefs({ kind: 'place', place: storage.places[1]! })).toEqual([])
    })

    it('takes what was freed off the page before the engine measures again', () => {
        const after = withoutFreed(storage, [{ root: 'agent', agentId: 'ada', path: 'leads.csv' }, { root: 'caches' }])
        expect(after.usedBytes).toBe(900 - 100 - 150)
        expect(after.places.find(p => p.id === 'coworker:ada')).toMatchObject({ bytes: 200, largest: [] })
        expect(after.places.find(p => p.id === 'caches')?.bytes).toBe(0)
        expect(after.places.find(p => p.id === 'logs')?.bytes).toBe(50)
    })

    it('keeps what was freed off the page until the engine measured again', () => {
        expect(shownStorage(storage, [])).toBe(storage)
        expect(shownStorage(storage, [{ root: 'caches' }]).usedBytes).toBe(750)
        expect(freedSettled({ measuring: true }, 0)).toBe(false)
        expect(freedSettled({ measuring: false }, 1)).toBe(false)
        expect(freedSettled({ measuring: false }, 0)).toBe(true)
    })
})
