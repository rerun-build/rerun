import type { ConversationRoutine } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { fetchRoutineRuns } from '@/api/chat'
import { useCaller } from '@/auth/useCaller'

const NONE: ConversationRoutine[] = []

// The routines that carry on this conversation and what their runs found (RER-1295): read on opening it,
// and again at the end of each turn, a routine's run included: the engine writes the run before it tells
// the hub the conversation is free. A failed read leaves them out.
export function useRoutineRuns(sessionId: string | null, busy: boolean): ConversationRoutine[] {
    const caller = useCaller()
    const [read, setRead] = useState<{ sessionId: string; routines: ConversationRoutine[] } | null>(null)
    const [turnsEnded, setTurnsEnded] = useState(0)
    const [wasBusy, setWasBusy] = useState(busy)
    if (busy !== wasBusy) {
        setWasBusy(busy)
        if (!busy) setTurnsEnded(count => count + 1)
    }

    useEffect(() => {
        if (!sessionId || !caller) return
        let cancelled = false
        fetchRoutineRuns(caller, sessionId)
            .then(routines => !cancelled && setRead({ sessionId, routines }))
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [sessionId, caller, turnsEnded])

    return read && read.sessionId === sessionId ? read.routines : NONE
}
