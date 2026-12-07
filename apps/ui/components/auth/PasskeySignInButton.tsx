'use client'

import { finishPasskeyAloneSignInAction, startPasskeyAloneSignInAction } from '@/app/api/_actions/two-step.actions'
import { LastUsedBadge } from '@/components/auth/LastUsedBadge'
import { desktopBrowserSignInAvailable } from '@/components/desktop-shell/desktop-sign-in'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useErrorText } from '@/hooks/useErrorText'
import { rememberSignInMethod, useLastSignInMethod } from '@/lib/auth/last-sign-in'
import { AlertCircleIcon, KeyIcon } from '@/lib/icons'
import { browserSupportsWebAuthn, browserSupportsWebAuthnAutofill, startAuthentication, WebAuthnAbortService } from '@simplewebauthn/browser'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

// Asked again before the hub's challenge runs out, so a page left open still offers a good one.
const AUTOFILL_RENEW_MS = 4 * 60 * 1000

const neverChanges = () => () => {}
// The desktop app's window has no reliable passkeys: its sign-in goes through the browser.
const passkeysHere = () => browserSupportsWebAuthn() && !desktopBrowserSignInAvailable()

// Whether the button shows, for a page that lays the other ways in out around it.
export function usePasskeySignInOffered(): boolean {
    return useSyncExternalStore(neverChanges, passkeysHere, () => false)
}

// The email field offers this device's passkeys among its suggestions while it is on screen.
const autofillField = () => document.querySelector('input[autocomplete~="webauthn"]') !== null

// A passkey alone opens the account at aal2: it names the account, and the device has checked the
// person. A window closed or cancelled is no error; the other ways in stay where they are.
//
// The browser runs one passkey request at a time, and a new one cancels the one under way: the
// button's window cancels the email field's suggestions, which come back as soon as it closes, and
// the suggestions are not renewed while the window is open.
export function PasskeySignInButton({ onSignedIn }: { onSignedIn: () => void }) {
    const t = useTranslations('auth.passkey')
    const errorText = useErrorText()
    const supported = usePasskeySignInOffered()
    const usedLast = useLastSignInMethod() === 'passkey'
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const signedIn = useRef(false)
    const windowOpen = useRef(false)
    const renewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    const offerAutofill = useRef<(() => void) | null>(null)

    const finish = async (response: Awaited<ReturnType<typeof startAuthentication>>): Promise<boolean> => {
        setBusy(true)
        setError(null)
        const finished = await finishPasskeyAloneSignInAction({ response })
        if (!finished.ok) {
            setBusy(false)
            setError(errorText(finished))
            return false
        }
        signedIn.current = true
        rememberSignInMethod('passkey')
        onSignedIn()
        return true
    }

    const signIn = async () => {
        if (busy || windowOpen.current) return
        setError(null)
        windowOpen.current = true
        clearTimeout(renewTimer.current)
        try {
            const started = await startPasskeyAloneSignInAction()
            if (!started.ok) setError(errorText(started))
            const response = started.ok ? await startAuthentication({ optionsJSON: started.options }).catch(() => null) : null
            if (response && (await finish(response))) return
        } finally {
            windowOpen.current = false
        }
        offerAutofill.current?.()
    }

    useEffect(() => {
        if (!supported) return
        let live = true
        const offer = async () => {
            clearTimeout(renewTimer.current)
            if (!live || windowOpen.current || !autofillField() || !(await browserSupportsWebAuthnAutofill())) return
            const started = await startPasskeyAloneSignInAction()
            if (!live || windowOpen.current || !started.ok) return
            renewTimer.current = setTimeout(() => void offer(), AUTOFILL_RENEW_MS)
            const response = await startAuthentication({ optionsJSON: started.options, useBrowserAutofill: true }).catch(() => null)
            if (!live || !response) return
            clearTimeout(renewTimer.current)
            if (!(await finish(response))) void offer()
        }
        offerAutofill.current = () => void offer()
        void offer()
        return () => {
            live = false
            offerAutofill.current = null
            clearTimeout(renewTimer.current)
            if (!signedIn.current) WebAuthnAbortService.cancelCeremony()
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a new `finish` each render would restart the browser's passkey request
    }, [supported])

    if (!supported) return null
    return (
        <>
            <Button variant="outline" className="w-full gap-2" onClick={() => void signIn()} loading={busy}>
                <KeyIcon className="size-4" />
                <span>{t('continue')}</span>
                {usedLast && <LastUsedBadge />}
            </Button>
            {error && (
                <Alert variant="danger" role="alert">
                    <AlertCircleIcon />
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}
        </>
    )
}
