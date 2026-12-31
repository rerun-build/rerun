'use client'

import { useBrand } from '@/components/brand/BrandProvider'
import { Button } from '@/components/ui/button'
import { ConnectButton } from '@/components/services/connect-link/ConnectButton'
import { ConnectElsewhere } from '@/components/services/connect-link/ConnectElsewhere'
import type { PendingLink } from '@/components/services/connect-link/connect-link'
import { useLinkSignIn } from '@/components/services/connect-link/use-link-sign-in'
import { openPendingSignInPopup, redirectPendingSignInPopup } from '@/components/services/sign-in-popup'
import { RefusalError, useErrorText, useThrownText, type Refusal } from '@/hooks/useErrorText'
import { useOAuthPopupResult } from '@/hooks/useOAuthPopupResult'
import { usePopupClosePoll } from '@/hooks/usePopupClosePoll'
import { CheckCircle2Icon, ExternalLinkIcon, Loader2Icon, XCircleIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'
import { desktopServiceSignInAvailable, signInThroughBrowser, type DesktopServiceSignIn } from '@/lib/desktop-shell/service-sign-in'
import type { SignInService } from '@/lib/oauth/sign-in-window'
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react'

const RESULT_TYPES = ['mcp-oauth-success', 'mcp-oauth-error'] as const

// Offered when the server refuses Rerun's sign-in: a coworker can still use the app in its browser.
export type AskCoworker = { app: string; name?: string; send: (prompt: string) => void }

type McpOAuthAuthorizeProps = {
    url: string
    agentId: string
    serverName: string
    // What the sign-in window says is being connected.
    service: SignInService
    // The registry key when the server is a catalog app; absent for a server added by hand.
    serviceKey?: string
    onAuthorized: () => void
    // Starts the sign-in at mount, in the window the caller opened inside its click handler.
    autoStart?: boolean
    pendingPopup?: Window | null
    // The sign-in link that click is copying, in place of a window: this fills it, then waits for it.
    pendingLink?: PendingLink
    // Whether the wait for that link carries its own Cancel; the card around it may have one.
    cancelable?: boolean
    // Signs in a Vault entry rather than a coworker's own server: the token lands on the entry, for
    // every coworker using it, and `agentId` is ignored.
    vaultItemId?: string
    askCoworker?: AskCoworker
}

const SIGN_IN_REFUSED = 'signInRedirectNotAllowed'

type OAuthState = 'idle' | 'discovering' | 'ready' | 'authorizing' | 'authorized' | 'error'

type DiscoveryResult = {
    metadata: Record<string, unknown>
    clientInfo: Record<string, unknown> | null
}

export function McpOAuthAuthorize({ url, agentId, serverName, service, serviceKey, onAuthorized, autoStart, pendingPopup, pendingLink, cancelable = true, vaultItemId, askCoworker }: McpOAuthAuthorizeProps) {
    const t = useTranslations('agent.mcpOAuthAuthorize')
    const brand = useBrand()
    const errorText = useErrorText()
    const thrownText = useThrownText()
    const [state, setState] = useState<OAuthState>('idle')
    const [error, setError] = useState<string | null>(null)
    const [signInRefused, setSignInRefused] = useState(false)
    const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null)

    const discover = useCallback(async () => {
        if (!url.trim()) return
        setState('discovering')
        setError(null)
        setSignInRefused(false)
        setDiscovery(null)
        try {
            const res = await fetch('/api/mcp/oauth/discover', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url }),
            })
            const data = await res.json()
            if (!res.ok) throw new RefusalError(data)
            setDiscovery(data)
            setState('ready')
        } catch (err) {
            pendingPopup?.close()
            pendingLink?.drop()
            setError(thrownText(err, t('discoveryFailed')))
            setState('error')
        }
    }, [url, pendingPopup, pendingLink, t, thrownText])

    useEffect(() => {
        if (url.trim()) discover()
    }, [discover, url])

    const armResult = useOAuthPopupResult<{ type: string; serverName?: string } & Refusal>('mcp-oauth', RESULT_TYPES, data => {
        if (data.type === 'mcp-oauth-success') {
            setState('authorized')
            onAuthorized()
        } else {
            setError(errorText(data, t('authorizationFailed')))
            setState('error')
        }
    }, data => !data.serverName || data.serverName === serverName)

    const watchPopup = usePopupClosePoll(() => setState(s => (s === 'authorizing' ? 'ready' : s)))

    const target = vaultItemId ? { vaultItemId } : serviceKey ? { agentId, key: serviceKey } : { agentId, server: serverName }
    const endDesktopSignIn = (result: DesktopServiceSignIn) => {
        if (result.ok) {
            setState('authorized')
            onAuthorized()
        } else {
            setError(errorText(result))
            setSignInRefused(result.code === SIGN_IN_REFUSED)
            setState('error')
        }
    }
    const link = useLinkSignIn({ target, fallbackError: t('authorizationFailed'), pendingLink, onEnd: endDesktopSignIn })
    const copyLink = (pending: PendingLink) => {
        setState('ready')
        void link.start(pending)
    }

    const startAuth = async (popup: Window | null) => {
        if (!discovery) return
        setState('authorizing')
        setError(null)
        setSignInRefused(false)
        // The desktop app opens the provider in the system browser, which never sees a cookie set in
        // the app: the sign-in goes there through a ticket.
        if (desktopServiceSignInAvailable()) {
            endDesktopSignIn(await signInThroughBrowser(target, t('authorizationFailed')))
            return
        }
        armResult()
        try {
            const res = await fetch('/api/mcp/oauth/start', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(vaultItemId ? { vaultItemId, serverName, mcpUrl: url } : { agentId, serverName, mcpUrl: url }),
            })
            const data = await res.json()
            if (!res.ok) throw new RefusalError(data)

            watchPopup(redirectPendingSignInPopup(popup, data.authorizationUrl))
        } catch (err) {
            popup?.close()
            setError(thrownText(err, t('startFailed')))
            setSignInRefused(err instanceof RefusalError && err.refusal.code === SIGN_IN_REFUSED)
            setState('error')
        }
    }

    const autoStartedRef = useRef(false)
    const autoStartOnce = useEffectEvent(() => {
        if (autoStartedRef.current || (!desktopServiceSignInAvailable() && (!pendingPopup || pendingPopup.closed))) return
        autoStartedRef.current = true
        if (pendingLink) void link.start(pendingLink)
        else void startAuth(pendingPopup ?? null)
    })
    useEffect(() => {
        if (autoStart && state === 'ready') autoStartOnce()
    }, [autoStart, state])

    if (link.phase) return <ConnectElsewhere initial={!pendingLink} onCopyAgain={link.phase === 'waiting' ? link.copyAgain : undefined} onCancel={cancelable ? link.cancel : undefined} />

    if (state === 'discovering') {
        return (
            <div className="flex items-center gap-2 text-sm text-muted-foreground py-1">
                <Loader2Icon className="size-3.5 animate-spin" />
                <span>{t('discovering')}</span>
            </div>
        )
    }

    if (state === 'authorized') {
        return (
            <div className="flex items-center gap-2 text-sm text-success py-1">
                <CheckCircle2Icon className="size-3.5" />
                <span>{t('connected')}</span>
            </div>
        )
    }

    if (state === 'error') {
        return (
            <div className="space-y-2 py-1">
                <div className="flex items-start gap-2 text-sm text-destructive">
                    <XCircleIcon className="mt-[3px] size-3.5 shrink-0" />
                    <span className="min-w-0 break-words">{error}</span>
                </div>
                {signInRefused && askCoworker ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" onClick={() => askCoworker.send(t('useBrowserPrompt', { app: askCoworker.app, brand: brand.name }))}>
                            {askCoworker.name ? t('askNamed', { name: askCoworker.name }) : t('askCoworker')}
                        </Button>
                        <Button variant="ghost" size="sm" onClick={discover}>
                            {t('retry')}
                        </Button>
                    </div>
                ) : (
                    <ConnectButton variant="outline" onConnect={discover} onCopyLink={discovery && !signInRefused ? copyLink : undefined}>
                        {t('retry')}
                    </ConnectButton>
                )}
            </div>
        )
    }

    if (state === 'ready' || state === 'authorizing') {
        return (
            <ConnectButton
                wide
                variant="outline"
                onConnect={() => startAuth(openPendingSignInPopup(service))}
                onCopyLink={copyLink}
                disabled={state === 'authorizing'}
            >
                {state === 'authorizing' ? (
                    <Loader2Icon className="size-3.5 animate-spin me-1.5" />
                ) : (
                    <ExternalLinkIcon className="size-3.5 me-1.5" />
                )}
                {state === 'authorizing' ? t('waiting') : t('connect')}
            </ConnectButton>
        )
    }

    return null
}
