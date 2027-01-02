'use client'

import { reportBestEffortFailure, type SessionHistoryEntry, type ThreadFolders, type ThreadPlaces } from '@rerun/contracts'
import { useCallback, useEffect, useState } from 'react'

import { isRefusal } from '@/hooks/useActionRead'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { onConversationGone } from '@/lib/chat/conversation-gone'
import { lastKnown } from '@/lib/reads/last-known'

export type ChangeEntries = (entries: SessionHistoryEntry[]) => SessionHistoryEntry[]

type Parts = { folders: ThreadFolders; places: ThreadPlaces; archived: { entries: SessionHistoryEntry[]; total: number } }
// `pages`: the newest threads of each place opened, never those of a search.
type KeptThreads = Partial<Parts> & { pages: Record<string, SessionHistoryEntry[]> }

const BOOT_PART = { folders: 'threadFolders', places: 'threadPlaces', archived: 'agentArchived' } as const
const COWORKERS_KEPT = 20

const kept = lastKnown<KeptThreads>(COWORKERS_KEPT)
const keptOf = (agentId: string): KeptThreads => kept.get(agentId) ?? { pages: {} }

export const keptPage = (agentId: string, place: string): SessionHistoryEntry[] | null => keptOf(agentId).pages[place] ?? null

export function keepPage(agentId: string, place: string, entries: SessionHistoryEntry[]): void {
    const threads = keptOf(agentId)
    kept.keep(agentId, { ...threads, pages: { ...threads.pages, [place]: entries } })
}

export const dropKeptThreads = (agentId: string): void => kept.drop(agentId)

function changedThreads(threads: KeptThreads, change: ChangeEntries): KeptThreads {
    const { archived } = threads
    const archivedEntries = archived && change(archived.entries)
    return {
        ...threads,
        pages: Object.fromEntries(Object.entries(threads.pages).map(([place, entries]) => [place, change(entries)])),
        ...(archived && archivedEntries && { archived: { entries: archivedEntries, total: archived.total - (archived.entries.length - archivedEntries.length) } }),
    }
}

// A thread renamed, filed or gone: every list that holds it opens on the change next time.
export function changeKeptThreads(agentId: string, change: ChangeEntries): void {
    const threads = kept.get(agentId)
    if (threads) kept.keep(agentId, changedThreads(threads, change))
}

// Archived or deleted from its tab or from the Classic list, while the panel is closed.
onConversationGone(sessionId => kept.change(threads => changedThreads(threads, entries => entries.filter(entry => entry.id !== sessionId))))

/**
 * What the list shows around its threads (their folders, the counts of the places, the archived ones),
 * opened on the last known answer and read again with `readCount`. Null until it was read once. A read
 * that fails leaves what was there, unless the hub refused it.
 */
export function useKeptPart<K extends keyof Parts>(part: K, agentId: string, readCount: number): [Parts[K] | null, (change: (current: Parts[K]) => Parts[K]) => void] {
    type Held = { agentId: string; value: Parts[K] | null }
    const opening = (): Held => ({ agentId, value: (keptOf(agentId)[part] as Parts[K] | undefined) ?? null })
    const [held, setHeld] = useState<Held>(opening)
    const current = held.agentId === agentId ? held : opening()
    if (current !== held) setHeld(current)

    useEffect(() => {
        let alive = true
        readBootPartFor(BOOT_PART[part], agentId).then(
            value => alive && setHeld({ agentId, value: value as Parts[K] }),
            (error: unknown) => {
                reportBestEffortFailure(error, `thread list: ${part}`)
                if (!alive || !isRefusal(error)) return
                dropKeptThreads(agentId)
                setHeld({ agentId, value: null })
            }
        )
        return () => {
            alive = false
        }
    }, [part, agentId, readCount])

    useEffect(() => {
        if (held.value) kept.keep(held.agentId, { ...keptOf(held.agentId), [part]: held.value })
    }, [part, held])

    const change = useCallback((next: (value: Parts[K]) => Parts[K]) => setHeld(previous => (previous.value ? { ...previous, value: next(previous.value) } : previous)), [])
    return [current.value, change]
}
