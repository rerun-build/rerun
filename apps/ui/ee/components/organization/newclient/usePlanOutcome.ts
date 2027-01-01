'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

import { CONSOLE_NEW_WORKSPACE } from '@/ee/lib/organizations/console-routes'

import { awaitPlanOutcome, type PlanOutcome } from './plan-outcome'
import type { Settling } from './PlanPayment'

// Follows a payment to what it led to: the one just confirmed here, or `returnedFrom`, the session the bank of the
// card sent the person back with.
export function usePlanOutcome(returnedFrom: string | null, onOutcome: (outcome: PlanOutcome) => void) {
    const [settling, setSettling] = useState<Settling>(returnedFrom === null ? null : 'soon')
    const [returning, setReturning] = useState(returnedFrom !== null)
    const page = useRef<AbortController>(null)
    const latest = useRef(onOutcome)
    useEffect(() => {
        latest.current = onOutcome
    })

    const follow = useCallback(
        (sessionId: string, confirmed: boolean, signal: AbortSignal) =>
            awaitPlanOutcome(sessionId, { confirmed, signal, onSlow: () => setSettling('slow') }).then(outcome => {
                if (!outcome) return
                setSettling(null)
                setReturning(false)
                latest.current(outcome)
            }),
        [],
    )

    useEffect(() => {
        const controller = new AbortController()
        page.current = controller
        if (returnedFrom) {
            void follow(returnedFrom, false, controller.signal).then(() => {
                if (!controller.signal.aborted) window.history.replaceState(null, '', CONSOLE_NEW_WORKSPACE)
            })
        }
        return () => controller.abort()
    }, [returnedFrom, follow])

    const confirmed = (sessionId: string) => {
        if (!page.current) return
        setSettling('soon')
        void follow(sessionId, true, page.current.signal)
    }
    return { settling, returning, confirmed }
}
