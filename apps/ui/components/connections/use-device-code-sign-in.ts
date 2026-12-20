'use client'

import { sleep } from '@rerun/contracts'

import { useErrorText, type Refusal } from '@/hooks/useErrorText'
import { openSignInPage, reserveSignInPage } from '@/lib/desktop-shell/service-sign-in'
import { trackAiConnectionFailed } from '@/lib/engine/ai-connection-analytics'
import { useCopy } from '@/lib/use-copy'
import type { AiConnectionSurface } from '@rerun/analytics'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'

export type DeviceCode = { userCode: string; verificationUrl: string; pollIntervalMs: number; expiresAt: number }

type DeviceCodeStart<Code extends DeviceCode> = { ok: true; deviceCode: Code } | ({ ok: false } & Refusal)

type DeviceCodeRefusal = Refusal & { reason?: string }

// `slowDownMs` is the provider asking for more room between polls (RFC 8628): it is added to the
// interval for this poll and every one after it.
export type DeviceCodePoll<Approval> = { status: 'pending'; slowDownMs?: number } | { status: 'approved'; approval: Approval } | ({ status: 'error' } & DeviceCodeRefusal)

type DeviceCodeSignInPhase = 'idle' | 'starting' | 'waiting' | 'connected'

export type DeviceCodeSignIn<Code extends DeviceCode> = {
    phase: DeviceCodeSignInPhase
    pending: Code | null
    expired: boolean
    error: string | null
    opening: boolean
    copied: boolean
    // Since the code was handed out, ticking while it waits for the provider's approval.
    waitedMs: number
    start: () => Promise<void>
    copy: () => void
}

export type DeviceCodeSignInOptions<Code extends DeviceCode, Approval> = {
    provider: 'codex' | 'grok' | 'kimi' | 'microsoft'
    surface: AiConnectionSurface
    // The code takes the machine a few seconds to make: past the click, Safari would block the tab.
    // It is opened blank on the click instead, and sent to the provider's page once the code is there.
    reservePage?: boolean
    start: () => Promise<DeviceCodeStart<Code>>
    poll: (code: Code) => Promise<DeviceCodePoll<Approval>>
    apply: (approval: Approval) => Promise<{ success: boolean } & Refusal>
    // A refusal that ends the wait at once. Any other one (the hub or its database out of reach for a
    // moment) is polled through, so an approval given meanwhile is still picked up, up to
    // MAX_FAILED_POLLS in a row.
    isFinalRefusal: (refusal: DeviceCodeRefusal) => boolean
}

// A second click asks the provider for a second code and opens a second tab, the first code then
// goes nowhere.
const OPEN_LOCK_MS = 5000
const COPIED_MS = 2000
const WAITED_TICK_MS = 1000
export const MAX_FAILED_POLLS = 6
// Past any code OpenAI or xAI hands out: the wait ends here even if a code claims to live longer.
export const MAX_WAIT_MS = 60 * 60_000

// The person types a short code on the provider's own page while the hub polls for the approval.
export function useDeviceCodeSignIn<Code extends DeviceCode, Approval>(options: DeviceCodeSignInOptions<Code, Approval>): DeviceCodeSignIn<Code> {
    const t = useTranslations('connections.errors')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [pending, setPending] = useState<Code | null>(null)
    const [busy, setBusy] = useState(false)
    const [connected, setConnected] = useState(false)
    const [expired, setExpired] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const { copied, copy: copyText } = useCopy(COPIED_MS)
    const [startedAt, setStartedAt] = useState(0)
    const [now, setNow] = useState(0)
    const [opening, setOpening] = useState(false)
    const openingRef = useRef(false)
    // Callers pass inline handlers: keyed on them, the poll would restart on every render above.
    const optionsRef = useRef(options)
    useEffect(() => {
        optionsRef.current = options
    }, [options])

    const start = useCallback(async () => {
        if (openingRef.current) return
        openingRef.current = true
        setOpening(true)
        const lock = sleep(OPEN_LOCK_MS)
        const { provider, surface, reservePage } = optionsRef.current
        const page = reservePage ? reserveSignInPage() : { open: openSignInPage, release: () => {} }
        setError(null)
        setExpired(false)
        setConnected(false)
        setBusy(true)
        try {
            const next = await optionsRef.current.start()
            if (!next.ok) {
                page.release()
                setError(errorText(next, t('startFailed')))
                trackAiConnectionFailed(provider, 'oauth', surface, 'start_failed', next.error ?? undefined)
                return
            }
            setPending(next.deviceCode)
            setStartedAt(Date.now())
            setNow(Date.now())
            page.open(next.deviceCode.verificationUrl)
        } catch {
            page.release()
            setError(t('startFailed'))
            trackAiConnectionFailed(provider, 'oauth', surface, 'start_failed', 'Could not start the connection')
        } finally {
            setBusy(false)
            await lock
            openingRef.current = false
            setOpening(false)
        }
    }, [t, errorText])

    const copy = useCallback(() => {
        if (pending) copyText(pending.userCode)
    }, [pending, copyText])

    useEffect(() => {
        if (!pending) return
        const timer = setInterval(() => setNow(Date.now()), WAITED_TICK_MS)
        return () => clearInterval(timer)
    }, [pending])

    // Poll until the person approves, the code expires, or the row unmounts. Each poll is armed once
    // the one before has answered, so two never cross, and `cancelled` guards the in-flight action so
    // a late answer cannot revive a torn-down flow.
    useEffect(() => {
        if (!pending) return
        const deadline = Math.min(pending.expiresAt, Date.now() + MAX_WAIT_MS)
        let cancelled = false
        let failedPolls = 0
        let interval = pending.pollIntervalMs
        let timer: ReturnType<typeof setTimeout>

        const poll = async () => {
            const { provider, surface } = optionsRef.current
            if (Date.now() > deadline) {
                setPending(null)
                setExpired(true)
                setError(t('codeExpired'))
                trackAiConnectionFailed(provider, 'oauth', surface, 'code_expired')
                return
            }
            // A poll that failed to reach the server is tried again at the next one, and counts for nothing.
            const res = await optionsRef.current.poll(pending).catch(() => null)
            if (cancelled) return
            if (res?.status === 'pending') {
                failedPolls = 0
                interval += res.slowDownMs ?? 0
            }
            const passing = res?.status === 'error' && !optionsRef.current.isFinalRefusal(res) && ++failedPolls < MAX_FAILED_POLLS
            if (!res || res.status === 'pending' || passing) {
                timer = setTimeout(poll, interval)
                return
            }
            if (res.status === 'error') {
                setPending(null)
                setError(errorText(res))
                trackAiConnectionFailed(provider, 'oauth', surface, 'device_auth_failed', res.error ?? undefined)
                return
            }
            // `pending` is cleared only once the caller has taken the approval: clearing it first
            // re-runs this effect, whose cleanup would cancel the answer still on its way.
            const applied = await optionsRef.current.apply(res.approval).catch(() => ({ success: false, error: tCommon('somethingWentWrong') }))
            if (cancelled) return
            setPending(null)
            if (applied.success) setConnected(true)
            else setError(errorText(applied, t('saveConnectionFailed')))
        }

        timer = setTimeout(poll, interval)
        return () => {
            cancelled = true
            clearTimeout(timer)
        }
    }, [pending, t, tCommon, errorText])

    const phase: DeviceCodeSignInPhase = connected ? 'connected' : pending ? 'waiting' : busy ? 'starting' : 'idle'

    return { phase, pending, expired, error, opening, copied, waitedMs: pending ? now - startedAt : 0, start, copy }
}
