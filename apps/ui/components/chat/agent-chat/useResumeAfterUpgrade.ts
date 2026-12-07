'use client'

import { useCallback, useEffect, useRef, useState } from 'react'

// Stripe's webhook lands in seconds; past this, the notice offers to resume by hand.
const RESUME_STALL_MS = 30_000

type ResumeAfterUpgradeOptions = {
    coworker: string
    sessionId: string | null
    // The plan has landed: no longer trialing, and the credit has room again.
    upgradeLanded: boolean
    // A model picked from a spent plan's notice, counted so each pick resumes once.
    resumePicks: number
    // Clears the failure and sends the turn on again.
    pickTaskBackUp: () => void
}

/**
 * A task stopped by the trial's end or a spent plan, picked back up on its own once the plan was paid
 * or another model was picked. The plan lands through Stripe's webhook, not the payment itself, so the
 * task waits for the credit to have room before it carries on.
 */
export function useResumeAfterUpgrade({ coworker, sessionId, upgradeLanded, resumePicks, pickTaskBackUp }: ResumeAfterUpgradeOptions) {
    const [resumeAfterUpgrade, setResumeAfterUpgrade] = useState(false)
    const [resumeStalled, setResumeStalled] = useState(false)
    const resume = useCallback(() => {
        setResumeAfterUpgrade(false)
        pickTaskBackUp()
    }, [pickTaskBackUp])
    useEffect(() => {
        if (resumeAfterUpgrade && upgradeLanded) resume()
    }, [resumeAfterUpgrade, upgradeLanded, resume])
    // Run after the render that holds the new pick: the transport reads the model from a ref that
    // render sets.
    const resumedPicksRef = useRef(0)
    useEffect(() => {
        if (resumePicks === resumedPicksRef.current) return
        resumedPicksRef.current = resumePicks
        resume()
    }, [resumePicks, resume])
    useEffect(() => {
        if (!resumeAfterUpgrade) return
        const timer = setTimeout(() => setResumeStalled(true), RESUME_STALL_MS)
        return () => clearTimeout(timer)
    }, [resumeAfterUpgrade])
    useEffect(() => {
        setResumeAfterUpgrade(false)
    }, [sessionId])

    // What the trial's notice is handed: the coworker it speaks of, and the resume under way.
    const trialUpgrade = {
        coworker,
        onPaid: () => {
            setResumeStalled(false)
            setResumeAfterUpgrade(true)
        },
        resuming: resumeAfterUpgrade,
        onResumeNow: resumeStalled ? resume : undefined,
    }
    return { resumeAfterUpgrade, trialUpgrade }
}
