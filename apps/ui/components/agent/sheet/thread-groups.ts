import type { SessionHistoryEntry } from '@rerun/contracts'
import { isRunOf, THREAD_FOLDER_NONE, threadOriginOf, type RoutineRef } from '@rerun/contracts'

import { folderOfPlace } from './thread-folders'
import type { ThreadsRequest } from './useThreadPages'

export type ThreadPlace = 'needs' | 'chats' | 'coworkers' | `routine:${string}` | `folder:${string}`

const ROUTINE_PREFIX = 'routine:'

export const routinePlace = (routine: RoutineRef): ThreadPlace => `${ROUTINE_PREFIX}${routine.byTitle ? 't' : 'n'}:${routine.name}`

function routineOf(place: ThreadPlace): RoutineRef | null {
    if (!place.startsWith(ROUTINE_PREFIX)) return null
    const rest = place.slice(ROUTINE_PREFIX.length)
    return { byTitle: rest.startsWith('t'), name: rest.slice(2) }
}

// What the list reads for a place; Needs you comes from the requests waiting, not from the history.
// A place leaves out the threads filed in a folder; an engine that keeps none has nothing to leave out.
export function requestOfPlace(place: ThreadPlace): ThreadsRequest | null {
    if (place === 'needs') return null
    const folder = folderOfPlace(place)
    if (folder) return { filter: 'all', options: { folder } }
    const unfiled = { folder: THREAD_FOLDER_NONE }
    if (place === 'chats') return { filter: 'chats', options: unfiled }
    if (place === 'coworkers') return { filter: 'coworkers', options: unfiled }
    const routine = routineOf(place)
    return routine && { filter: 'automations', options: { routine, ...unfiled } }
}

// Whether a thread sits in a place: one restored from Archived goes back to its own, and one filed
// in a folder sits there alone.
export function inPlace(entry: SessionHistoryEntry, place: ThreadPlace): boolean {
    if (place === 'needs') return false
    const folder = folderOfPlace(place)
    if (folder) return entry.folderId === folder
    if (entry.folderId) return false
    if (place === 'chats') return threadOriginOf(entry.source) === 'chat'
    if (place === 'coworkers') return threadOriginOf(entry.source) === 'coworker'
    const routine = routineOf(place)
    return !!routine && isRunOf(entry, routine)
}
