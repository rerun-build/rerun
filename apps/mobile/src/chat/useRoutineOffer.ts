import { ROUTINE_OFFER_SETTLE_MS } from '@rerun/contracts'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert } from 'react-native'

import { decideRoutineOffer, fetchRoutineOffer } from '@/api/chat'
import { useAuth } from '@/auth/AuthProvider'
import { translatorFor } from '@/i18n/translator'

export type RoutineOfferShown = { state: 'offered' | 'creating' | 'created'; coworkerName: string }

// How long "Routine created" stays before the card leaves.
const CREATED_SHOWN_MS = 6000

// The web's RoutineOfferDock: the offer to make the first real mission of a trial a routine, in the
// conversation it ran in. The hub writes it a moment after the run ends, so it is read on opening the
// conversation and again shortly after each turn.
export function useRoutineOffer(sessionId: string | null, busy: boolean) {
    const { session, me } = useAuth()
    const caller = useMemo(() => (session && me ? { accessToken: session.access_token, workspaceId: me.workspace.id } : null), [session, me])
    const [shown, setShown] = useState<(RoutineOfferShown & { sessionId: string }) | null>(null)
    const current = shown && shown.sessionId === sessionId ? shown : null

    const show = useCallback(
        (offer: { coworkerName: string } | null) => sessionId && setShown(previous => (offer ? { sessionId, state: 'offered', coworkerName: offer.coworkerName } : previous?.sessionId === sessionId && previous.state !== 'offered' ? previous : null)),
        [sessionId]
    )

    const refresh = useCallback(async () => {
        if (!sessionId || !caller) return
        show(await fetchRoutineOffer(caller, sessionId))
    }, [sessionId, caller, show])

    useEffect(() => {
        if (!sessionId || !caller) return
        let cancelled = false
        fetchRoutineOffer(caller, sessionId)
            .then(offer => !cancelled && show(offer))
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [sessionId, caller, show])

    const wasBusy = useRef(busy)
    useEffect(() => {
        const turnEnded = wasBusy.current && !busy
        wasBusy.current = busy
        if (!turnEnded) return
        const timer = setTimeout(() => refresh().catch(() => {}), ROUTINE_OFFER_SETTLE_MS)
        return () => clearTimeout(timer)
    }, [busy, refresh])

    useEffect(() => {
        if (current?.state !== 'created') return
        const timer = setTimeout(() => setShown(null), CREATED_SHOWN_MS)
        return () => clearTimeout(timer)
    }, [current?.state])

    const decide = useCallback(
        async (decision: 'create' | 'dismiss') => {
            if (!sessionId || !caller) return
            const coworkerName = current?.coworkerName ?? ''
            setShown(decision === 'dismiss' ? null : { sessionId, state: 'creating', coworkerName })
            try {
                await decideRoutineOffer(caller, sessionId, decision, Intl.DateTimeFormat().resolvedOptions().timeZone)
                if (decision === 'create') setShown({ sessionId, state: 'created', coworkerName })
            } catch {
                Alert.alert(translatorFor('mobileCards')('routineOffer.failed'))
                await refresh().catch(() => {})
            }
        },
        [sessionId, caller, current, refresh]
    )

    return { shown: current, decide }
}

export type RoutineOffer = ReturnType<typeof useRoutineOffer>
