'use client'

import { useEffect } from 'react'

type WaitingRowsStore = { getState: () => { hydrate: (workspaceId: number, userId: string) => void; refresh: () => Promise<void> } }

// Loads what waits for this member in one store of the inbox (the mentions, the messages of the team), and
// reads it again when the tab comes back: a row read on the phone leaves the list here too. New ones
// arrive through `useNotificationsRealtime`.
export function useWaitingRowsSync(store: WaitingRowsStore, workspaceId: number | undefined, userId: string | undefined) {
    useEffect(() => {
        if (workspaceId && userId) store.getState().hydrate(workspaceId, userId)
    }, [store, workspaceId, userId])

    useEffect(() => {
        const refresh = () => void store.getState().refresh()
        window.addEventListener('focus', refresh)
        return () => window.removeEventListener('focus', refresh)
    }, [store])
}
