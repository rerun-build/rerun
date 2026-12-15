import { Directory, File, Paths } from 'expo-file-system'
import { useCallback, useSyncExternalStore } from 'react'

import { useAuth } from '@/auth/AuthProvider'

const NONE: string[] = []

// Ids kept on this phone for each workspace, one file per workspace in `folderName`: what only this
// device decides (the coworkers pinned, the Boxes folded), with no column nor route on the hub.
export function workspaceDeviceList(folderName: string) {
    const folder = () => new Directory(Paths.document, folderName)
    const fileOf = (workspaceId: number) => new File(folder(), `${workspaceId}.json`)
    const memory = new Map<number, string[]>()
    const listeners = new Set<() => void>()

    const read = (workspaceId: number): string[] => {
        const known = memory.get(workspaceId)
        if (known) return known
        let ids: string[] = []
        try {
            const file = fileOf(workspaceId)
            if (file.exists) {
                const parsed: unknown = JSON.parse(file.textSync())
                if (Array.isArray(parsed)) ids = parsed.filter((id): id is string => typeof id === 'string')
            }
        } catch {}
        memory.set(workspaceId, ids)
        return ids
    }

    const write = (workspaceId: number, ids: string[]) => {
        memory.set(workspaceId, ids)
        try {
            folder().create({ intermediates: true, idempotent: true })
            fileOf(workspaceId).write(JSON.stringify(ids))
        } catch {}
        for (const listener of listeners) listener()
    }

    const subscribe = (listener: () => void) => {
        listeners.add(listener)
        return () => {
            listeners.delete(listener)
        }
    }

    return { read, write, subscribe }
}

type DeviceList = ReturnType<typeof workspaceDeviceList>

// The list of the open workspace, and a way to replace it from what it holds now.
export function useWorkspaceDeviceList(list: DeviceList): [string[], (next: (current: string[]) => string[]) => void] {
    const { me } = useAuth()
    const workspaceId = me?.workspace.id
    const ids = useSyncExternalStore(list.subscribe, () => (workspaceId === undefined ? NONE : list.read(workspaceId)))
    const update = useCallback((next: (current: string[]) => string[]) => workspaceId !== undefined && list.write(workspaceId, next(list.read(workspaceId))), [list, workspaceId])
    return [ids, update]
}
