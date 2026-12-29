import { THREAD_FOLDER_NONE, type SessionSource, type ThreadFolderFilter } from '@rerun/contracts'

// Where each filed thread of a coworker sits: its engine session, then its folder.
export type FolderOf = ReadonlyMap<string, string>

// A filed thread the list still shows, with what places it, for the places to leave it out of their counts.
export type FiledThread = { engineSessionId: string; folderId: string; source: SessionSource; title: string; automationName: string | null }

// A list asked for the threads of one folder, or of none, with where each filed thread sits.
export type FolderRead = { folder: ThreadFolderFilter; folderOf: FolderOf }

type Page<T> = { items: T[]; before: string | null }

// An IN list goes in the URL of the read: kept short enough for any proxy on the way.
export const IDS_PER_READ = 100
// A list that leaves the filed threads out reads at most this many pages to fill one.
const UNFILED_PAGES_MAX = 5

export const isFolderNone = (folder: ThreadFolderFilter) => folder === THREAD_FOLDER_NONE

export function threadsOfFolder(folderOf: FolderOf, folderId: string): string[] {
    return [...folderOf].flatMap(([sessionId, id]) => (id === folderId ? [sessionId] : []))
}

export function idChunks(ids: readonly string[]): string[][] {
    return Array.from({ length: Math.ceil(ids.length / IDS_PER_READ) }, (_, index) => ids.slice(index * IDS_PER_READ, (index + 1) * IDS_PER_READ))
}

/**
 * The newest threads of a folder, each chunk of its sessions read on its own, then merged into one page.
 * `cursorOf` is the time a page is cut at: the next one reads the threads at or before it.
 */
export async function readFolderPage<T>(ids: readonly string[], read: (chunk: string[]) => Promise<Page<T>>, cursorOf: (item: T) => string, limit: number): Promise<Page<T>> {
    const pages = await Promise.all(idChunks(ids).map(read))
    const merged = pages.flatMap(page => page.items).sort((a, b) => cursorOf(b).localeCompare(cursorOf(a)))
    const kept = merged.slice(0, limit)
    const last = kept.at(-1)
    const hasOlder = merged.length > limit || pages.some(page => page.before !== null)
    return { items: kept, before: hasOlder && last ? cursorOf(last) : null }
}

/**
 * A page of the threads `keep` leaves in, read on until it is full: the filed threads a page held
 * would otherwise leave it short, or empty, while older ones wait. `keyOf` drops the thread on the
 * edge of two pages, which comes back on both.
 */
export async function readUntilFull<T>(read: (before?: string) => Promise<Page<T>>, keep: (item: T) => boolean, keyOf: (item: T) => string, limit: number, before?: string): Promise<Page<T>> {
    const kept: T[] = []
    const seen = new Set<string>()
    let cursor = before
    for (let page = 0; page < UNFILED_PAGES_MAX; page++) {
        const got = await read(cursor)
        for (const item of got.items) {
            if (seen.has(keyOf(item))) continue
            seen.add(keyOf(item))
            if (keep(item)) kept.push(item)
        }
        if (!got.before || kept.length >= limit) return { items: kept, before: got.before }
        cursor = got.before
    }
    return { items: kept, before: cursor ?? null }
}
