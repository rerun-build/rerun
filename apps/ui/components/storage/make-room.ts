import { DAY_MS, type MachineStorage, type StorageItem, type StoragePlace } from '@rerun/contracts'

const MONTH_MS = 30 * DAY_MS
// A place that grew less than this in a week is not worth a look of its own.
const GROWTH_POINTED_BYTES = 1024 ** 3

type PlacedItem = { item: StorageItem; place: StoragePlace }

export type MakeRoomSuggestion = { kind: 'grew'; place: StoragePlace; bytes: number; items: PlacedItem[] } | { kind: 'forgotten'; bytes: number; items: PlacedItem[] }

const sizeOf = (items: PlacedItem[]) => items.reduce((sum, { item }) => sum + item.bytes, 0)

// What frees room once someone has looked at it, biggest first: each place that grew a lot this week,
// then the large files nobody changed for a month. The caches and the logs are left to the quick wins.
export function makeRoomSuggestions(storage: MachineStorage, now: number): MakeRoomSuggestion[] {
    const grew: MakeRoomSuggestion[] = storage.places
        .filter(place => !place.clearable && place.kind !== 'home' && place.grewBytes >= GROWTH_POINTED_BYTES && place.largest.length > 0)
        .map(place => {
            const items = place.largest.map(item => ({ item, place }))
            return { kind: 'grew', place, bytes: sizeOf(items), items }
        })
    const forgotten = storage.places.flatMap(place => place.largest.filter(item => item.action === 'delete' && now - Date.parse(item.modifiedAt) > MONTH_MS).map(item => ({ item, place }))).sort((a, b) => b.item.bytes - a.item.bytes)
    const suggestions = forgotten.length ? [...grew, { kind: 'forgotten' as const, bytes: sizeOf(forgotten), items: forgotten }] : grew
    return suggestions.sort((a, b) => b.bytes - a.bytes)
}
