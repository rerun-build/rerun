'use client'

import { useEffect, useRef } from 'react'

type PaidAppPollOptions = {
    intervalMs: number
    // How long the wait may last: past it the polls stop and `onExpired` runs.
    lifetimeMs: number
    // Resolves to false once there is nothing left to wait for. A poll that throws counts as a wait, and
    // `waiting` turns false when the wait ended while the poll was on its way.
    poll: (waiting: () => boolean) => Promise<boolean>
    onExpired?: () => void
    slowAfterMs?: number
    onSlow?: () => void
}

// Asks a paid app's provider again every few seconds while a connection waits on the person (a QR code
// to scan, an approval in an app, an allow page in another tab). Each poll is armed once the one before
// has answered, so two never cross, and nothing runs once `waitingFor` is null or the dialog unmounts.
export function usePaidAppPoll(waitingFor: string | null, { intervalMs, lifetimeMs, slowAfterMs, ...handlers }: PaidAppPollOptions) {
    // Callers pass inline handlers: keyed on them, the wait would start over on every render above.
    const handlersRef = useRef(handlers)
    useEffect(() => {
        handlersRef.current = handlers
    })

    useEffect(() => {
        if (!waitingFor) return
        let active = true
        let timer: ReturnType<typeof setTimeout>
        const expire = setTimeout(() => {
            active = false
            clearTimeout(timer)
            handlersRef.current.onExpired?.()
        }, lifetimeMs)
        const slow = slowAfterMs === undefined ? undefined : setTimeout(() => handlersRef.current.onSlow?.(), slowAfterMs)

        const tick = async () => {
            const again = await handlersRef.current.poll(() => active).catch(() => true)
            if (active && again) timer = setTimeout(() => void tick(), intervalMs)
        }

        timer = setTimeout(() => void tick(), intervalMs)
        return () => {
            active = false
            clearTimeout(timer)
            clearTimeout(expire)
            clearTimeout(slow)
        }
    }, [waitingFor, intervalMs, lifetimeMs, slowAfterMs])
}
