'use client'

import { listConversationRoutineRunsAction } from '@/app/api/_actions/conversation-routine-runs.actions'
import type { ConversationRoutine, ConversationRoutineRuns } from '@rerun/contracts'
import { type RefObject, useEffect, useEffectEvent, useRef, useState } from 'react'

const NONE: ConversationRoutine[] = []

const quietRunIds = (routines: ConversationRoutine[]) => new Set(routines.flatMap(routine => routine.runs.filter(run => run.outcome === 'nothing_new').map(run => run.id)))

// How the conversation reads its transcript again and puts it on screen. `sendingRef`: a message on
// its way, which a transcript read before it was stored would wipe off the screen.
export type RoutineRunsReload<M> = { readHistory: () => Promise<M[]>; applyHistory: (messages: M[]) => void; sendingRef: RefObject<boolean> }

// The routines that carry on this conversation and what their runs found (RER-1295): read on opening it
// and at the end of each turn, a routine's run included. A check that ended while the conversation was
// open streamed its turn there, though it left nothing in it: the transcript is read again, unless a
// turn started meanwhile, in which case the check stays unseen and the end of that turn reads it again.
export function useRoutineRuns<M>(sessionId: string | null, busy: boolean, reload?: RoutineRunsReload<M>): ConversationRoutine[] {
    const [read, setRead] = useState<{ sessionId: string; routines: ConversationRoutine[] } | null>(null)
    const [turnsEnded, setTurnsEnded] = useState(0)
    const [wasBusy, setWasBusy] = useState(busy)
    if (busy !== wasBusy) {
        setWasBusy(busy)
        if (!busy) setTurnsEnded(count => count + 1)
    }
    const quietSeen = useRef<{ sessionId: string; ids: Set<string> } | null>(null)
    const busyRef = useRef(busy)
    useEffect(() => {
        busyRef.current = busy
    }, [busy])

    const reloadHistory = async (): Promise<boolean> => {
        if (!reload) return true
        const history = await reload.readHistory()
        if (history.length === 0 || busyRef.current || reload.sendingRef.current) return false
        reload.applyHistory(history)
        return true
    }

    const apply = useEffectEvent((readFor: string, listed: ConversationRoutineRuns) => {
        setRead({ sessionId: readFor, routines: listed.routines })
        const ids = quietRunIds(listed.routines)
        const seen = quietSeen.current?.sessionId === readFor ? quietSeen.current.ids : null
        if (!seen || ![...ids].some(id => !seen.has(id))) {
            quietSeen.current = { sessionId: readFor, ids }
            return
        }
        void reloadHistory().then(reloaded => {
            if (reloaded && quietSeen.current?.sessionId === readFor) quietSeen.current = { sessionId: readFor, ids }
        })
    })

    useEffect(() => {
        if (!sessionId) return
        let cancelled = false
        void listConversationRoutineRunsAction(sessionId).then(listed => !cancelled && listed && apply(sessionId, listed))
        return () => {
            cancelled = true
        }
    }, [sessionId, turnsEnded])

    return read && read.sessionId === sessionId ? read.routines : NONE
}
