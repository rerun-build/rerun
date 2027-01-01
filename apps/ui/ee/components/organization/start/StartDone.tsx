'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { readOrganizationCheckoutAction } from '@/ee/actions/organization-start.actions'
import { CONSOLE_HOME, START_PATH } from '@/ee/lib/organizations/console-routes'
import { ClockIcon, InfoIcon } from '@/lib/icons'
import { HELP_EMAIL } from '@/lib/site'

import { POLL_MS, SLOW_AFTER_MS, SLOW_POLL_MS } from '../newclient/plan-outcome'
import { CloseLink, StartHeader } from './StartHeader'

// One message and what to do next, centered.
function StartFrame({ closeHref, children }: { closeHref: string; children: ReactNode }) {
    return (
        <div className="flex h-dvh flex-col bg-card text-foreground">
            <StartHeader leading={<CloseLink href={closeHref} />} />
            <main className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-4 py-10 sm:items-center sm:py-14">
                <div className="w-full max-w-md space-y-6">{children}</div>
            </main>
        </div>
    )
}

type StartDoneState = 'pending' | 'slow' | 'canceled' | 'trialUsed' | 'failed'

// Back from Stripe. `pending` while the organization is being opened, `slow` past the time it
// normally takes, `canceled` for a payment left, `trialUsed` for a card that already had its trial,
// `failed` for a check that keeps failing.
export function StartDoneView({ state, closeHref }: { state: StartDoneState; closeHref: string }) {
    const t = useTranslations('organization.startDone')
    if (state === 'canceled' || state === 'trialUsed')
        return (
            <StartFrame closeHref={closeHref}>
                <h1 className="text-3xl font-medium tracking-tight text-balance">{t(`${state}.title`)}</h1>
                <p className="text-sm text-muted-foreground text-pretty">{t(`${state}.description`)}</p>
                <Button asChild>
                    <Link href={START_PATH}>{t(`${state}.back`)}</Link>
                </Button>
            </StartFrame>
        )
    return (
        <StartFrame closeHref={closeHref}>
            <div className="space-y-2">
                <h1 className="text-3xl font-medium tracking-tight text-balance">{t('title')}</h1>
                <p className="text-sm text-muted-foreground text-pretty">{t('pending')}</p>
            </div>
            <div aria-hidden className="space-y-3 rounded-xl border border-border p-5">
                <div className="flex items-center gap-3">
                    <Skeleton className="size-10 rounded-lg" />
                    <div className="flex-1 space-y-2">
                        <Skeleton className="h-4 w-2/3" />
                        <Skeleton className="h-3 w-1/2" />
                    </div>
                </div>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
            </div>
            {(state === 'slow' || state === 'failed') && (
                <Alert variant="info" animated={false} glow={false}>
                    {state === 'slow' ? <ClockIcon /> : <InfoIcon />}
                    <AlertTitle>{t(`${state}.title`)}</AlertTitle>
                    <AlertDescription>
                        {t.rich(`${state}.description`, {
                            contact: chunks => (
                                <a href={`mailto:${HELP_EMAIL}`} className="underline underline-offset-4">
                                    {chunks}
                                </a>
                            ),
                        })}
                    </AlertDescription>
                </Alert>
            )}
        </StartFrame>
    )
}

const MAX_FAILURES = 5

// Asks the server every two seconds, then every ten once it is slow; the server opens the organization
// itself as soon as Stripe says the payment went through, without waiting for the webhook. A check that
// keeps failing stops asking: the page says to reload.
export function StartDoneScreen({ sessionId, initial, closeHref }: { sessionId: string; initial: 'pending' | 'canceled' | 'trialUsed'; closeHref: string }) {
    const [state, setState] = useState<StartDoneState>(initial)
    useEffect(() => {
        if (initial !== 'pending') return
        const startedAt = Date.now()
        let failures = 0
        let stopped = false
        let timer: ReturnType<typeof setTimeout>
        const poll = async () => {
            const result = await readOrganizationCheckoutAction(sessionId).catch(() => null)
            if (stopped) return
            if (result?.ok && result.state === 'ready') return window.location.assign(CONSOLE_HOME)
            if (result?.ok && result.state !== 'pending') return setState(result.state)
            failures = result?.ok ? 0 : failures + 1
            if (failures >= MAX_FAILURES) return setState('failed')
            const slow = Date.now() - startedAt > SLOW_AFTER_MS
            setState(slow ? 'slow' : 'pending')
            timer = setTimeout(poll, slow ? SLOW_POLL_MS : POLL_MS)
        }
        timer = setTimeout(poll, POLL_MS)
        return () => {
            stopped = true
            clearTimeout(timer)
        }
    }, [initial, sessionId])
    return <StartDoneView state={state} closeHref={closeHref} />
}
