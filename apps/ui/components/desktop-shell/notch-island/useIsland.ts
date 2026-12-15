'use client'

import { bestEffort, type CoworkerDockNote } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import { useInboxPeek, type InboxPeek, type PeekAnswerOutcome } from '@/hooks/useInboxPeek'
import { DOCK_CLOCK_SKEW_MS, freshNotes } from '@/lib/desktop-shell/coworker-dock-notes'

import { currentAlert, enqueueAlerts, isIslandRequest, islandAnswerText, islandRequestOf, noteKey, opensIsland } from './island-state'

// How long a run that ended, or a request, keeps the island open, unless the pointer holds it: a
// request left alone folds away and keeps waiting in Rerun, instead of covering the window under it.
const DONE_SHOWN_MS = 7000
const REQUEST_SHOWN_MS = 10_000

const NO_NOTES: CoworkerDockNote[] = []
const LOADING: InboxPeek = { state: 'loading' }

type IslandSound = 'request' | 'done'

const SOUND_URL: Record<IslandSound, string> = { request: '/sounds/island-request.wav', done: '/sounds/island-done.wav' }
const SOUND_VOLUME = 0.7

function playIslandSound(sound: IslandSound): void {
    const audio = new Audio(SOUND_URL[sound])
    audio.volume = SOUND_VOLUME
    // A system that refuses to play (no output, autoplay held back) leaves the island silent.
    bestEffort(audio.play(), 'notch island sound')
}

/**
 * The note the island opens on by itself, out of what a coworker said since the window opened, or
 * since the main window moved to another workspace: never what already waited. A request stays until
 * it is answered, here or anywhere else, folded away by the person, or left alone a few seconds, and
 * the next one waits its turn; a run that ended goes sooner. One short sound as each note comes in.
 */
export function useIslandAlert(published: readonly CoworkerDockNote[] | undefined, workspaceKey: string | undefined, held: boolean, sounds: boolean) {
    const notes = published ?? NO_NOTES
    const [openedAt] = useState(() => Date.now())
    const seen = useRef(new Set<string>())
    const since = useRef<{ workspaceKey: string | undefined; at: number } | null>(null)
    const [queue, setQueue] = useState<CoworkerDockNote[]>([])

    useEffect(() => {
        if (!published) return
        if (!since.current) since.current = { workspaceKey, at: openedAt }
        else if (since.current.workspaceKey !== workspaceKey) {
            since.current = { workspaceKey, at: Date.now() }
            setQueue([])
        }
        const arrivals = freshNotes(published, seen.current, since.current.at - DOCK_CLOCK_SKEW_MS).filter(opensIsland)
        if (arrivals.length === 0) return
        setQueue(current => enqueueAlerts(current, arrivals))
        if (sounds) playIslandSound(arrivals.some(isIslandRequest) ? 'request' : 'done')
    }, [published, workspaceKey, openedAt, sounds])

    const current = currentAlert(queue, notes)
    const currentId = current?.id
    const letGo = useCallback((id: string) => setQueue(queued => queued.filter(note => note.id !== id)), [])
    const dismiss = useCallback(() => {
        if (currentId) letGo(currentId)
    }, [currentId, letGo])

    const shownFor = current ? (current.status === 'done' ? DONE_SHOWN_MS : REQUEST_SHOWN_MS) : null
    useEffect(() => {
        if (!currentId || shownFor === null || held) return
        const timer = setTimeout(() => letGo(currentId), shownFor)
        return () => clearTimeout(timer)
    }, [currentId, shownFor, held, letGo])

    return { note: current, dismiss }
}

/** The request of the note the island shows, read as the inbox reads it, and its answer sent the same way. */
export function useIslandRequest(note: CoworkerDockNote | null, name: string) {
    const request = note && isIslandRequest(note) ? note : null
    const key = request ? noteKey(request) : undefined
    const target = { agentId: request?.agentId ?? '', sessionId: request?.sessionId ?? null, engineSessionId: request?.engineSessionId ?? null }
    const { peek: read, peekRevision, answer } = useInboxPeek(target, request !== null, key)
    // The read of the previous request stays until this one's lands: never shown, never answered.
    const peek = key !== undefined && peekRevision === key ? read : LOADING
    const [sending, setSending] = useState(false)

    const shown = useMemo(() => (request ? islandRequestOf(request, name, peek, sending) : null), [request, name, peek, sending])

    const send = useCallback(
        async (value: string): Promise<PeekAnswerOutcome> => {
            const text = islandAnswerText(peek, value)
            if (!text) return 'stale'
            setSending(true)
            try {
                return await answer(text)
            } finally {
                setSending(false)
            }
        },
        [peek, answer]
    )

    return { request: shown, send }
}
