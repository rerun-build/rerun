'use client'

import { useEffect, useRef } from 'react'

import type { Tables } from '@/app/api/database.types'

type SessionRow = Tables<'sessions'>
type SessionMatch = Partial<Pick<SessionRow, 'id' | 'agent_id' | 'owner_user_id'>>

type SessionListener = {
    match: SessionMatch
    onInsert?: (row: SessionRow) => void
    onUpdate?: (row: SessionRow) => void
    // Every deletion of the table, in every workspace, with only the row's id (RER-796).
    onDelete?: (row: Pick<SessionRow, 'id'>) => void
    // Events may have been missed: read again.
    onResync?: () => void
    // Off for a listener whose rows were read as it mounted (default: true). One that waited long for the
    // channel is read all the same: nothing listened for it in between.
    resyncOnFirstJoin?: boolean
}

// The channel opens a moment after the chat on every page load: reading again for that moment would double
// the reads of each one. Past this, a run may well have ended in between.
const LONG_WAIT_MS = 2000

// Each listener, with the time it began to listen.
const listeners = new Map<() => SessionListener, number>()

const matches = (match: SessionMatch, row: SessionRow) => (Object.keys(match) as (keyof SessionMatch)[]).every(column => row[column] === match[column])

/** What the sessions channel of the tab hands to the rest of the app. Called by `useSessionsRealtime` only. */
export const sessionRows = {
    insert: (row: SessionRow) => {
        for (const listener of listeners.keys()) if (matches(listener().match, row)) listener().onInsert?.(row)
    },
    update: (row: SessionRow) => {
        for (const listener of listeners.keys()) if (matches(listener().match, row)) listener().onUpdate?.(row)
    },
    delete: (row: Pick<SessionRow, 'id'>) => {
        for (const listener of listeners.keys()) listener().onDelete?.(row)
    },
    resync: ({ firstJoin }: { firstJoin: boolean }) => {
        for (const [listener, since] of listeners) if (!firstJoin || listener().resyncOnFirstJoin !== false || Date.now() - since > LONG_WAIT_MS) listener().onResync?.()
    },
}

/**
 * Listens to some rows of `sessions` through the one channel the tab opens on them
 * (`useSessionsRealtime`). Realtime checks every write of the table against every subscription open
 * on it, so a second channel for rows the first one already brings is paid by every write (RER-1956).
 */
export function useSessionRows({ enabled = true, ...listener }: SessionListener & { enabled?: boolean }) {
    const live = useRef(listener)
    useEffect(() => {
        live.current = listener
    })
    // Rows asked for anew were read just now: the listener starts over, its wait too.
    const rows = [listener.match.id, listener.match.agent_id, listener.match.owner_user_id].join('|')
    useEffect(() => {
        if (!enabled) return
        const current = () => live.current
        listeners.set(current, Date.now())
        return () => {
            listeners.delete(current)
        }
    }, [enabled, rows])
}
