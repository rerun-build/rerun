'use client'

import { ConnectButton } from '@/components/services/connect-link/ConnectButton'
import { ConnectElsewhere } from '@/components/services/connect-link/ConnectElsewhere'
import type { PendingLink } from '@/components/services/connect-link/connect-link'
import { useLinkSignIn } from '@/components/services/connect-link/use-link-sign-in'
import { openPendingSignInPopup, redirectPendingSignInPopup } from '@/components/services/sign-in-popup'
import { RefusalError, useErrorText, useThrownText, type Refusal } from '@/hooks/useErrorText'
import { useOAuthPopupResult } from '@/hooks/useOAuthPopupResult'
import { usePopupClosePoll } from '@/hooks/usePopupClosePoll'
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon, XCircleIcon } from '@/lib/icons'
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { desktopServiceSignInAvailable, signInThroughBrowser, type DesktopServiceSignIn } from '@/lib/desktop-shell/service-sign-in'
import type { SignInService } from '@/lib/oauth/sign-in-window'

export type BrokeredConnectProps = {
    agentId: string
    // The registry key of the account being connected: the slug, or `slug@id` for another account.
    instanceKey: string
    service: SignInService
    onAuthorized: (accountLabel?: string) => void
    // Starts the sign-in at mount, in the window the caller opened inside its click handler.
    autoStart?: boolean
    pendingPopup?: Window | null
    // The sign-in link that click is copying, in place of a window: this fills it, then waits for it.
    pendingLink?: PendingLink
    // Whether the wait for that link carries its own Cancel; the card around it may have one.
    cancelable?: boolean
    // Signs in a Vault entry rather than a coworker's own account: `instanceKey` is then its id too,
    // and `agentId` is ignored.
    vaultItemId?: string
}

type BrokeredFlow = {
    // The callback page publishes `<channel>-success` and `<channel>-error` on it.
    channel: 'composio-oauth' | 'managed-oauth'
    startPath: string
    startFailed: string
    // Sent along with a coworker's own account; a Vault entry knows its server.
    serverName?: string
    notice?: ReactNode
}

type BrokeredResult = { type: string; key?: string; accountLabel?: string; email?: string } & Refusal

type ConnectState = 'idle' | 'authorizing' | 'authorized' | 'error'

// Connect a service whose sign-in Rerun brokers: the popup runs the hosted sign-in, the callback
// settles it server-side, and here we only drive the popup and react to its result over a
// same-origin BroadcastChannel (survives COOP-severed openers).
export function BrokeredConnect({ agentId, instanceKey, service, onAuthorized, autoStart, pendingPopup, pendingLink, cancelable = true, vaultItemId, channel, startPath, startFailed, serverName, notice }: BrokeredConnectProps & BrokeredFlow) {
    const t = useTranslations('services.connect')
    const errorText = useErrorText()
    const thrownText = useThrownText()
    const [state, setState] = useState<ConnectState>('idle')
    const [accountLabel, setAccountLabel] = useState<string | null>(null)
    const [error, setError] = useState<string | null>(null)

    const armResult = useOAuthPopupResult<BrokeredResult>(channel, [`${channel}-success`, `${channel}-error`], data => {
        if (data.type === `${channel}-success`) {
            const account = data.accountLabel ?? data.email
            setAccountLabel(account ?? null)
            setState('authorized')
            onAuthorized(account)
        } else {
            setError(errorText(data, t('authorizationFailed')))
            setState('error')
        }
    }, data => !data.key || data.key === instanceKey)

    const watchPopup = usePopupClosePoll(() => setState(s => (s === 'authorizing' ? 'idle' : s)))

    const target = vaultItemId ? { vaultItemId } : { agentId, key: instanceKey }
    const endDesktopSignIn = (result: DesktopServiceSignIn) => {
        if (result.ok) {
            setState('authorized')
            onAuthorized()
        } else {
            setError(errorText(result))
            setState('error')
        }
    }
    const link = useLinkSignIn({ target, fallbackError: t('authorizationFailed'), pendingLink, onEnd: endDesktopSignIn })
    const copyLink = (pending: PendingLink) => {
        setState('idle')
        void link.start(pending)
    }

    const startAuth = async (popup: Window | null) => {
        setState('authorizing')
        setError(null)
        if (desktopServiceSignInAvailable()) {
            endDesktopSignIn(await signInThroughBrowser(target, t('authorizationFailed')))
            return
        }
        armResult()
        try {
            const res = await fetch(startPath, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(vaultItemId ? target : { ...target, serverName }),
            })
            const data = await res.json()
            if (!res.ok) throw new RefusalError(data)

            watchPopup(redirectPendingSignInPopup(popup, data.authorizationUrl))
        } catch (err) {
            popup?.close()
            setError(thrownText(err, startFailed))
            setState('error')
        }
    }

    const autoStartedRef = useRef(false)
    const autoStartOnOpen = useEffectEvent(() => {
        if (!autoStart || autoStartedRef.current || (!desktopServiceSignInAvailable() && (!pendingPopup || pendingPopup.closed))) return
        autoStartedRef.current = true
        if (pendingLink) void link.start(pendingLink)
        else void startAuth(pendingPopup ?? null)
    })
    useEffect(() => {
        autoStartOnOpen()
    }, [])

    if (link.phase) return <ConnectElsewhere initial={!pendingLink} onCopyAgain={link.phase === 'waiting' ? link.copyAgain : undefined} onCancel={cancelable ? link.cancel : undefined} />

    if (state === 'authorized') {
        return (
            <div className="flex items-center gap-2 text-sm text-success py-1">
                <CheckCircle2Icon className="size-3.5" />
                <span>{accountLabel ? t('connectedAs', { account: accountLabel }) : t('connected')}</span>
            </div>
        )
    }

    if (state === 'error') {
        return (
            <div className="space-y-2 py-1">
                <div className="flex items-center gap-2 text-sm text-destructive">
                    <XCircleIcon className="size-3.5 shrink-0" />
                    <span className="truncate">{error}</span>
                </div>
                <ConnectButton variant="outline" onConnect={() => startAuth(openPendingSignInPopup(service))} onCopyLink={copyLink}>
                    {t('retry')}
                </ConnectButton>
            </div>
        )
    }

    const connectButton = (
        <ConnectButton wide variant="outline" onConnect={() => startAuth(openPendingSignInPopup(service))} onCopyLink={copyLink} disabled={state === 'authorizing'}>
            {state === 'authorizing' ? <Loader2Icon className="size-3.5 animate-spin me-1.5" /> : <ExternalLinkIcon className="size-3.5 me-1.5" />}
            {state === 'authorizing' ? t('waiting') : t('connect')}
        </ConnectButton>
    )
    if (!notice) return connectButton
    return (
        <div className="space-y-2">
            {notice}
            {connectButton}
        </div>
    )
}
