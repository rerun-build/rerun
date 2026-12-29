'use client'

import { useClientValue } from '@rerun/ui/primitives'
import { useEffect, useMemo } from 'react'

import { keepsSignInOutcome, rememberSignInService, storedSignInOutcome, storedSignInService, type SettledState, type SignInService } from '@/lib/oauth/sign-in-window'

import { SignInCard } from './SignInCard'
import { SignInGround } from './SignInGround'

// Long enough to see that it worked, short enough not to wait for it. A refusal stays until it is read.
const CONNECTED_MS = 1600

const closeWindow = () => window.close()

export function SignInWindow({ service, settled }: { service: SignInService | null; settled: SettledState | null }) {
    return (
        <div data-app-sign-in className="h-dvh w-full">
            {settled ? <SettledWindow settled={settled} /> : <WaitingWindow service={service} />}
        </div>
    )
}

function WaitingWindow({ service }: { service: SignInService | null }) {
    useEffect(() => {
        if (!service) return
        // A browser that keeps no storage only loses the app's name on the last screen.
        try {
            rememberSignInService(window.sessionStorage, service)
        } catch {}
    }, [service])
    return <SignInCard service={service} outcome={{ state: 'waiting' }} onClose={closeWindow} />
}

// The app and how it went are only known to the browser, so the server renders the ground alone.
function SettledWindow({ settled }: { settled: SettledState }) {
    const inBrowser = useClientValue(() => true, false)
    const shown = useMemo(() => (inBrowser ? { service: storedSignInService(), outcome: storedSignInOutcome(settled) } : null), [inBrowser, settled])

    useEffect(() => {
        if (settled !== 'connected') return
        // Another app connected meanwhile takes this same window over, and clears the outcome in its click.
        const kept = keepsSignInOutcome()
        const timer = setTimeout(() => {
            if (!kept || keepsSignInOutcome()) closeWindow()
        }, CONNECTED_MS)
        return () => clearTimeout(timer)
    }, [settled])

    if (!shown) return <SignInGround />
    return <SignInCard {...shown} onClose={closeWindow} />
}
