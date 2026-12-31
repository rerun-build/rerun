import { z } from 'zod'
import { CHART_FALLBACK_COLOR, CHART_PALETTE } from './chart-palette.js'

// What the disk of the machine holds, place by place, as the engine measures it (GET /storage). `home`:
// what the coworkers left in the home of the engine's account, outside their own folders.
export const STORAGE_KINDS = ['coworker', 'uploads', 'shared', 'brain', 'caches', 'logs', 'home', 'system'] as const
export const storageKindSchema = z.enum(STORAGE_KINDS)
export type StorageKind = z.infer<typeof storageKindSchema>

// A palette of categories, not of states: the system, which nobody can free, stays grey.
const STORAGE_KIND_COLORS: Record<StorageKind, string> = {
    coworker: CHART_PALETTE[0],
    shared: CHART_PALETTE[4],
    brain: CHART_PALETTE[5],
    uploads: CHART_PALETTE[3],
    caches: CHART_PALETTE[2],
    logs: CHART_PALETTE[7],
    home: CHART_PALETTE[1],
    system: CHART_FALLBACK_COLOR,
}

export const storageKindColor = (kind: StorageKind) => STORAGE_KIND_COLORS[kind]

// Under 50 MB written in a week, a place is not pointed at as growing.
export const STORAGE_GROWTH_SHOWN_BYTES = 50 * 1024 ** 2

export const COWORKER_PARTS = ['files', 'database', 'memory', 'skills', 'browser'] as const
export const coworkerPartSchema = z.enum(COWORKER_PARTS)
export type CoworkerPart = z.infer<typeof coworkerPartSchema>

// `delete` removes the file or folder, `clear` empties a cache or the logs the machine rebuilds on its own.
export const storageActionSchema = z.enum(['delete', 'clear'])
export type StorageAction = z.infer<typeof storageActionSchema>

// How the hub frees a thing: a file of a coworker's workspace or of the shared folder goes through the
// files routes of the engine, a cache or the logs through POST /storage/clear. `cache` absent: every cache.
export const storageRefSchema = z.discriminatedUnion('root', [
    z.object({ root: z.literal('agent'), agentId: z.string().min(1), path: z.string().min(1) }),
    z.object({ root: z.literal('shared'), path: z.string().min(1) }),
    z.object({ root: z.literal('caches'), cache: z.string().min(1).optional() }),
    z.object({ root: z.literal('logs') }),
])
export type StorageRef = z.infer<typeof storageRefSchema>

// `path` is what the page shows, from the place's root (`workspace/exports/leads.csv`).
export const storageItemSchema = z.object({
    path: z.string(),
    bytes: z.number(),
    modifiedAt: z.string(),
    folder: z.boolean(),
    action: storageActionSchema.nullable(),
    ref: storageRefSchema.nullable(),
})
export type StorageItem = z.infer<typeof storageItemSchema>

export const storagePlaceSchema = z.object({
    id: z.string(),
    kind: storageKindSchema,
    bytes: z.number(),
    // What was written there over the last 7 days: what is growing.
    grewBytes: z.number(),
    // The engine gives the coworker's id on the machine; the hub hands the web and the app its id in the
    // app, which draws its face (`agentAddress`).
    coworker: z.object({ id: z.string(), name: z.string() }).optional(),
    parts: z.array(z.object({ part: coworkerPartSchema, bytes: z.number() })).optional(),
    largest: z.array(storageItemSchema),
    // A cache or the logs: emptied in one click, nothing of the coworkers' work is lost.
    clearable: z.boolean(),
    // Of the system: what Rerun itself weighs, the rest being the operating system. Absent where the
    // home is not measured either: the system then holds it too.
    rerunBytes: z.number().optional(),
})
export type StoragePlace = z.infer<typeof storagePlaceSchema>

// The coworkers of the Boxes a member does not reach, in one line without their names.
export const OTHER_COWORKERS_PLACE_ID = 'coworker:others'

export const machineStorageSchema = z.object({ diskBytes: z.number(), usedBytes: z.number(), measuredAt: z.string(), places: z.array(storagePlaceSchema) })
export type MachineStorage = z.infer<typeof machineStorageSchema>

// `storage` is null until the first measure ends; `measuring` says one is running.
export const machineStorageAnswerSchema = z.object({ storage: machineStorageSchema.nullable(), measuring: z.boolean() })
export type MachineStorageAnswer = z.infer<typeof machineStorageAnswerSchema>

// POST /storage/clear on the engine.
export const storageClearRequestSchema = z.object({ target: z.enum(['caches', 'logs']), cache: z.string().min(1).optional() })
export type StorageClearRequest = z.infer<typeof storageClearRequestSchema>

// The Storage page as the hub hands it to the web and the app. `canFree`: an admin of the workspace.
// `addStorage`: the way to a bigger disk, null where none is sold (self-hosted, a managed workspace).
export const machineStorageViewSchema = z.object({
    state: z.enum(['ready', 'noEngine', 'unreachable', 'outdated']),
    storage: machineStorageSchema.nullable(),
    measuring: z.boolean(),
    canFree: z.boolean(),
    addStorage: z.enum(['yes', 'adminOnly']).nullable(),
})
export type MachineStorageView = z.infer<typeof machineStorageViewSchema>

export const machineStorageQuerySchema = z.object({ fresh: z.enum(['1']).optional() })

export const MAX_STORAGE_FREE_REFS = 100
export const freeMachineStorageRequestSchema = z.object({ refs: z.array(storageRefSchema).min(1).max(MAX_STORAGE_FREE_REFS) })
export type FreeMachineStorageRequest = z.infer<typeof freeMachineStorageRequestSchema>

export type StorageTarget = { kind: 'item'; item: StorageItem; place: StoragePlace } | { kind: 'place'; place: StoragePlace } | { kind: 'items'; items: { item: StorageItem; place: StoragePlace }[] }

export function placeClearRef(place: StoragePlace): StorageRef | null {
    if (!place.clearable) return null
    if (place.kind === 'caches') return { root: 'caches' }
    return place.kind === 'logs' ? { root: 'logs' } : null
}

export function targetRefs(target: StorageTarget): StorageRef[] {
    if (target.kind === 'place') return [placeClearRef(target.place)].filter(ref => ref !== null)
    const items = target.kind === 'item' ? [target.item] : target.items.map(({ item }) => item)
    return items.flatMap(item => (item.ref ? [item.ref] : []))
}

export function targetBytes(target: StorageTarget): number {
    if (target.kind === 'item') return target.item.bytes
    if (target.kind === 'place') return target.place.bytes
    return target.items.reduce((sum, { item }) => sum + item.bytes, 0)
}

export type StorageKindTotal = { kind: StorageKind; bytes: number; grewBytes: number; places: StoragePlace[] }

// The kinds by size, the system always last: it is what is left once everything else is counted.
export function storageKindTotals(storage: MachineStorage): StorageKindTotal[] {
    const totals = STORAGE_KINDS.map(kind => {
        const places = storage.places.filter(place => place.kind === kind).sort((a, b) => b.bytes - a.bytes)
        return { kind, places, bytes: places.reduce((sum, place) => sum + place.bytes, 0), grewBytes: places.reduce((sum, place) => sum + place.grewBytes, 0) }
    }).filter(total => total.bytes > 0)
    return totals.sort((a, b) => (a.kind === 'system' ? 1 : b.kind === 'system' ? -1 : b.bytes - a.bytes))
}

export function largestStorageItems(storage: MachineStorage): { item: StorageItem; place: StoragePlace }[] {
    return storage.places.flatMap(place => place.largest.map(item => ({ item, place }))).sort((a, b) => b.item.bytes - a.item.bytes)
}

export function splitStoragePath(path: string): { name: string; folder: string } {
    const cut = path.replace(/\/$/, '').lastIndexOf('/')
    return cut < 0 ? { name: path, folder: '' } : { name: path.slice(cut + 1), folder: path.slice(0, cut) }
}

// What is left of the page once these refs are freed, before the engine measures again.
export function withoutFreed(storage: MachineStorage, refs: readonly StorageRef[]): MachineStorage {
    const freed = new Set(refs.map(ref => JSON.stringify(ref)))
    const clearsAll = (kind: StorageKind) => refs.some(ref => (kind === 'caches' && ref.root === 'caches' && !ref.cache) || (kind === 'logs' && ref.root === 'logs'))
    let usedBytes = storage.usedBytes
    const places = storage.places.map(place => {
        if (clearsAll(place.kind)) {
            usedBytes -= place.bytes
            return { ...place, bytes: 0, grewBytes: 0, largest: [] }
        }
        const gone = place.largest.filter(item => item.ref && freed.has(JSON.stringify(item.ref)))
        if (gone.length === 0) return place
        const goneBytes = gone.reduce((sum, item) => sum + item.bytes, 0)
        usedBytes -= goneBytes
        return { ...place, bytes: Math.max(0, place.bytes - goneBytes), largest: place.largest.filter(item => !gone.includes(item)) }
    })
    return { ...storage, usedBytes: Math.max(0, usedBytes), places }
}

// What the page shows while what was just freed may still be in the measure: hidden until a measure
// that started after it ends (`measuring` false, nothing being freed).
export function shownStorage(storage: MachineStorage, pending: readonly StorageRef[]): MachineStorage {
    return pending.length ? withoutFreed(storage, pending) : storage
}

// Whether a view the hub just answered may let go of what was freed: only once nothing is being freed
// and the engine is done measuring again.
export const freedSettled = (view: { measuring: boolean }, freeing: number) => !view.measuring && freeing === 0
