'use client'

import { OnboardingHeading, OnboardingPage, OnboardingStepLayout } from '@/components/onboarding/OnboardingPage'
import { LazyShowcase } from '@/components/onboarding/panels/LazyPanels'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useErrorText } from '@/hooks/useErrorText'
import { writeAuthReturnCookie } from '@/lib/auth/auth-return'
import type { ActionFailure } from '@/lib/i18n/action-error'
import { cn } from '@/lib/utils'
import { dropWebPush } from '@/lib/notifications/web-push'
import { createClient } from '@/supabase/client'
import { BorderBeam } from '@rerun/ui'
import { ScrollFade, Skeleton } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export type ConsentApproval = { ok: true; redirectTo: string } | ActionFailure

// What the client may be given: a workspace, or an organization. `blocked` says why one cannot be.
type ConsentTarget = { id: string; name: string; blocked: string | null }

type Props = {
    client: string
    host: string
    denyUrl: string
    account: string | null
    // What the client asks for, as the person reads it under the title.
    subtitle: string
    targetLabel: string
    targets: ConsentTarget[]
    empty: { title: string; body: string }
    revokeLater: string
    // The choice of access, its state held by the screen of each kind of target.
    access: ReactNode
    accessBlocked?: string
    onAllow: (targetId: string) => Promise<ConsentApproval>
}

function hereRoute(): string {
    return `${window.location.pathname}${window.location.search}`
}

function isWebAddress(url: string): boolean {
    const { protocol } = new URL(url)
    return protocol === 'https:' || protocol === 'http:'
}

function useSignInFirst(signedIn: boolean) {
    useEffect(() => {
        if (signedIn) return
        const back = hereRoute()
        writeAuthReturnCookie(back)
        window.location.replace(`/auth?next=${encodeURIComponent(back)}`)
    }, [signedIn])
}

// The screen an MCP client signing in by OAuth sends the person to: signed in, they pick what the
// client may reach and how, signed out, they sign in first and come back.
export function McpConsentShell({ client, host, denyUrl, account, subtitle, targetLabel, targets, empty, revokeLater, access, accessBlocked, onAllow }: Props) {
    const t = useTranslations('auth.mcpConsent')
    const errorText = useErrorText()
    const [targetId, setTargetId] = useState<string | null>(targets.find(target => !target.blocked)?.id ?? null)
    const [status, setStatus] = useState<'idle' | 'approving' | 'leaving' | 'done'>('idle')
    const approving = useRef(false)
    const [error, setError] = useState<string | null>(null)
    useSignInFirst(account !== null)

    if (account === null) {
        return (
            <OnboardingPage stepKey="signed-out" panel={<LazyShowcase />}>
                <OnboardingStepLayout
                    heading={
                        <div className="flex w-full max-w-sm flex-col items-center gap-3">
                            <h1 className="sr-only">{t('title', { client })}</h1>
                            <Skeleton className="h-9 w-2/3" />
                            <Skeleton className="h-5 w-full" />
                        </div>
                    }
                >
                    <Skeleton className="h-10 w-full" />
                </OnboardingStepLayout>
            </OnboardingPage>
        )
    }

    // An app's own scheme (cursor://…) opens the app and leaves this tab where it is.
    const leave = (url: string) => {
        window.location.href = url
        setStatus(isWebAddress(url) ? 'leaving' : 'done')
    }

    if (status === 'done') {
        return (
            <OnboardingPage stepKey="done" panel={<LazyShowcase />}>
                <OnboardingStepLayout heading={<OnboardingHeading title={t('doneTitle', { client })} subtitle={t('doneBody', { client })} />} />
            </OnboardingPage>
        )
    }

    const switchAccount = async () => {
        setStatus('leaving')
        await dropWebPush()
        await createClient().auth.signOut({ scope: 'local' })
        window.location.href = `/auth?next=${encodeURIComponent(hereRoute())}`
    }

    const secondary = (
        <div className="flex flex-col gap-1">
            <Button variant="ghost" className="w-full text-muted-foreground" onClick={() => leave(denyUrl)} disabled={status !== 'idle'}>
                {t('deny')}
            </Button>
            <Button variant="ghost" className="w-full text-muted-foreground" onClick={() => void switchAccount()} disabled={status !== 'idle'}>
                {t('switchAccount')}
            </Button>
        </div>
    )

    if (targets.length === 0) {
        return (
            <OnboardingPage stepKey="no-target" panel={<LazyShowcase />}>
                <OnboardingStepLayout heading={<OnboardingHeading title={empty.title} subtitle={empty.body} />}>{secondary}</OnboardingStepLayout>
            </OnboardingPage>
        )
    }

    const blockedReason = targetId === null ? (targets[0]?.blocked ?? undefined) : accessBlocked

    const allow = async () => {
        if (targetId === null || blockedReason || approving.current) return
        approving.current = true
        setStatus('approving')
        setError(null)
        const approval = await onAllow(targetId)
        if (!approval.ok) {
            approving.current = false
            setError(errorText(approval))
            setStatus('idle')
            return
        }
        leave(approval.redirectTo)
    }

    return (
        <OnboardingPage stepKey="consent" panel={<LazyShowcase />}>
            <OnboardingStepLayout size="question" heading={<OnboardingHeading title={t('title', { client })} subtitle={<span className="break-words">{subtitle}</span>} />}>
                <div className="space-y-5">
                    <div role="radiogroup" aria-label={targetLabel} className="space-y-2">
                        <span className="block px-1 text-sm font-medium">{targetLabel}</span>
                        <ScrollFade className="-mx-1 max-h-48 px-1 py-1">
                            <div className="grid gap-2">
                                {targets.map(target => {
                                    const selected = target.id === targetId
                                    return (
                                        <TooltipDisabledReason key={target.id} reason={target.blocked ?? undefined} className="flex w-full">
                                            <button
                                                type="button"
                                                role="radio"
                                                aria-checked={selected}
                                                disabled={!!target.blocked}
                                                onClick={() => setTargetId(target.id)}
                                                className={cn(
                                                    'relative w-full rounded-lg px-3 py-2.5 text-start ring-1 ring-border transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                                                    selected ? 'bg-brand/5' : 'enabled:hover:ring-foreground/20',
                                                )}
                                            >
                                                {selected && <BorderBeam animated pattern="arcs" tone="brand" glow width={1} duration={7} />}
                                                <span className="block truncate text-sm font-medium">{target.name}</span>
                                                {target.blocked && <span className="block text-xs text-muted-foreground">{target.blocked}</span>}
                                            </button>
                                        </TooltipDisabledReason>
                                    )
                                })}
                            </div>
                        </ScrollFade>
                    </div>

                    {access}

                    <div className="space-y-1 px-1 text-xs text-muted-foreground">
                        <p className="break-words">{revokeLater}</p>
                        <p className="break-all">{t('redirectsTo', { host })}</p>
                    </div>

                    {error && <p className="text-center text-sm text-destructive">{error}</p>}

                    <div className="flex flex-col gap-1">
                        <TooltipDisabledReason reason={blockedReason} className="flex w-full">
                            <Button size="lg" className="w-full" onClick={() => void allow()} disabled={!!blockedReason || status === 'leaving'} loading={status === 'approving'}>
                                {t('allow')}
                            </Button>
                        </TooltipDisabledReason>
                        {secondary}
                    </div>
                </div>
            </OnboardingStepLayout>
        </OnboardingPage>
    )
}
