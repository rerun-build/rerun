import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'

import { readPaidApp, type PaidAppSlug, type PaidAppView } from '@/api/paid-apps'
import { useCaller } from '@/auth/useCaller'
import { useStableCallback } from '@/lib/use-stable-callback'

const messageOf = (err: unknown) => (err instanceof Error ? err.message : null)

// The paid app as the hub sees it, read again each time the screen comes back on top (the store's
// sheet closed over it, Slack's page left) and whenever a step asks.
export function usePaidApp(app: PaidAppSlug) {
    const caller = useCaller()
    const [view, setView] = useState<PaidAppView | null>(null)
    const [failure, setFailure] = useState<string | null>(null)
    const [reading, setReading] = useState(false)
    const alive = useRef(true)
    const latestRead = useRef(0)

    useEffect(() => {
        alive.current = true
        return () => {
            alive.current = false
        }
    }, [])

    const reload = useCallback(async (): Promise<PaidAppView | null> => {
        if (!caller) return null
        const turn = ++latestRead.current
        setReading(true)
        try {
            const read = await readPaidApp(caller, app)
            if (alive.current) {
                setView(read)
                setFailure(null)
            }
            return read
        } catch (err) {
            if (alive.current) setFailure(messageOf(err) ?? '')
            return null
        } finally {
            if (alive.current && turn === latestRead.current) setReading(false)
        }
    }, [caller, app])

    useFocusEffect(
        useCallback(() => {
            void reload()
        }, [reload])
    )

    return { caller, view, failure, reading, reload }
}

// Asks `poll` every `everyMs` while `active`, until it answers false or `forMs` runs out.
export function usePolling(active: boolean, poll: () => Promise<boolean>, { everyMs, forMs, onExpired }: { everyMs: number; forMs: number; onExpired?: () => void }) {
    const latest = useStableCallback(poll)
    const expired = useStableCallback(() => onExpired?.())

    useEffect(() => {
        if (!active) return
        let stopped = false
        let busy = false
        const started = Date.now()
        const timer = setInterval(() => {
            if (stopped || busy) return
            if (Date.now() - started > forMs) {
                stopped = true
                clearInterval(timer)
                expired()
                return
            }
            busy = true
            latest()
                .then(goOn => {
                    if (!goOn) {
                        stopped = true
                        clearInterval(timer)
                    }
                })
                // A failed ask stays silent: the next one asks again, and the step's own button says why.
                .catch(() => undefined)
                .finally(() => {
                    busy = false
                })
        }, everyMs)
        return () => {
            stopped = true
            clearInterval(timer)
        }
    }, [active, everyMs, forMs, latest, expired])
}
