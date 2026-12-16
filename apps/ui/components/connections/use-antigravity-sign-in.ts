'use client'

import { cancelAntigravitySignInAction, finishAntigravitySignInAction, startAntigravitySignInAction } from '@/app/api/_actions/workspace-connection.actions'
import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { reserveSignInPage } from '@/lib/desktop-shell/service-sign-in'
import { trackAiConnectionFailed } from '@/lib/engine/ai-connection-analytics'
import type { AiConnectionSurface } from '@rerun/analytics'
import { sleep } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'

import type { GrokSignInTarget } from './use-grok-device-auth'
import type { CodeFlow } from './plan-connect/CodeInput'

// `expired`: the machine let the sign-in go (ten minutes, a code refused): only a new link helps.
type AntigravitySignInPhase = CodeFlow['phase'] | 'expired'

export type AntigravitySignIn = Omit<CodeFlow, 'phase'> & { phase: AntigravitySignInPhase; opening: boolean; start: () => Promise<void> }

type ConnectedHandler = (connectionId: string) => Promise<{ success: boolean } & Refusal>

// A refusal after which the code can only go to a new link.
const ENDS_THE_LINK: ReadonlySet<string> = new Set(['antigravitySignInExpired', 'antigravityCodeRefused'])

// A second click while the first link is being made would start a second sign-in on the machine.
const OPEN_LOCK_MS = 5000

// The machine runs Google's sign-in: "Sign in with Google" asks it for a link and opens it, the code
// Google shows comes back through `submit`, and the machine creates the connection itself. What comes
// back here is its id, never a token.
export function useAntigravitySignIn(onConnected: ConnectedHandler, surface: AiConnectionSurface, target: GrokSignInTarget): AntigravitySignIn {
    const t = useTranslations('connections.errors')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [session, setSession] = useState<{ ticket: string; expiresAt: number } | null>(null)
    const [expired, setExpired] = useState(false)
    const [busy, setBusy] = useState(false)
    const [connected, setConnected] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [opening, setOpening] = useState(false)
    const openingRef = useRef(false)
    const ticketRef = useRef<string | null>(null)
    const connectedRef = useRef(false)

    // The link ends with the machine's session: the screen says so rather than accept a dead code.
    useEffect(() => {
        if (!session) return
        const timer = setTimeout(() => {
            setSession(null)
            setExpired(true)
        }, Math.max(session.expiresAt - Date.now(), 0))
        return () => clearTimeout(timer)
    }, [session])

    // A dialog closed before the code came lets the machine's sign-in go now.
    useEffect(
        () => () => {
            if (ticketRef.current && !connectedRef.current) void cancelAntigravitySignInAction(ticketRef.current)
        },
        []
    )

    const start = useCallback(async () => {
        if (openingRef.current) return
        openingRef.current = true
        setOpening(true)
        const lock = sleep(OPEN_LOCK_MS)
        const page = reserveSignInPage()
        setError(null)
        setExpired(false)
        try {
            const res = await startAntigravitySignInAction(ticketRef.current ?? undefined)
            if (!res.ok) {
                page.release()
                setError(errorText(res, t('startFailed')))
                trackAiConnectionFailed('antigravity', 'oauth', surface, 'start_failed', res.error)
                return
            }
            ticketRef.current = res.ticket
            setSession({ ticket: res.ticket, expiresAt: res.expiresAt })
            page.open(res.verificationUrl)
        } catch {
            page.release()
            setError(t('startFailed'))
            trackAiConnectionFailed('antigravity', 'oauth', surface, 'start_failed')
        } finally {
            await lock
            openingRef.current = false
            setOpening(false)
        }
    }, [surface, t, errorText])

    const submit = useCallback(
        async (raw: string) => {
            const code = raw.trim()
            if (!code || busy || !session) return false
            setError(null)
            setBusy(true)
            try {
                const res = await finishAntigravitySignInAction({ ticket: session.ticket, code, ...target })
                if (!res.ok) {
                    setError(errorText(res))
                    if (ENDS_THE_LINK.has(res.code ?? '')) {
                        ticketRef.current = null
                        setSession(null)
                        setExpired(true)
                    }
                    trackAiConnectionFailed('antigravity', 'oauth', surface, 'oauth_exchange_failed', res.error)
                    return false
                }
                const applied = await onConnected(res.connectionId)
                if (!applied.success) {
                    setError(errorText(applied, t('saveTokenFailed')))
                    return false
                }
                connectedRef.current = true
                ticketRef.current = null
                setSession(null)
                setConnected(true)
                return true
            } catch {
                setError(tCommon('somethingWentWrong'))
                return false
            } finally {
                setBusy(false)
            }
        },
        [busy, session, target, onConnected, surface, t, tCommon, errorText]
    )

    const phase: AntigravitySignInPhase = connected ? 'connected' : busy ? 'checking' : session ? 'waiting' : expired ? 'expired' : 'idle'

    return { phase, error, opening, start, submit }
}
