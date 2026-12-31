'use client'

import { identifyPerson, track } from '@rerun/analytics/client'
import type { Currency } from '@rerun/contracts'
import { reportAdConversion } from '@rerun/contracts/browser'
import { PreferredCurrency } from '@rerun/ui/forms'
import { Logo } from '@rerun/ui/logo'
import { StepTransition } from '@rerun/ui/steps'
import { useCheckout } from '@stripe/react-stripe-js/checkout'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { acceptOrganizationTermsAction, readOrganizationCheckoutAction, startOrganizationAction } from '@/ee/actions/organization-billing.actions'
import { StripeCheckoutProvider, StripePaymentFields, StripePaymentFieldsSkeleton } from '@/ee/components/dialogs/billing/StripeCheckout'
import { CONSOLE_HOME, START_DONE_PATH, startWithoutTrialPath } from '@/ee/lib/organizations/console-routes'
import { personProperties } from '@/lib/analytics'
import { ClockIcon, InfoIcon, XIcon } from '@/lib/icons'
import { isFreshSignup, useReportAccountCreated } from '@/supabase/session/useReportAccountCreated'

import type { ConsoleResult } from '../types'
import { DEFAULT_BRAND_COLOR } from './BrandLook'
import type { StripeCharge } from './StartPayment'
import { StartView, type StartLook, type StartValues } from './StartView'

type StartScreenProps = { initial: StartValues; rootDomain: string | null; email: string | null; closeHref: string; userId: string; signedUpAt: string | null }

export function StartScreen(props: StartScreenProps) {
    return (
        <PreferredCurrency>
            <StartForm {...props} />
        </PreferredCurrency>
    )
}

function StartForm({ userId, signedUpAt, ...view }: StartScreenProps) {
    const { email } = view
    // The page has no session provider: it names the person itself, which merges the visitor of the
    // landing into the account, under the email the payment is told by too. It comes before the
    // report of the account born, which lands on the person named here.
    useEffect(() => {
        if (email) identifyPerson(email, personProperties(email))
        track('white_label_start_viewed', { account: isFreshSignup(signedUpAt) ? 'created' : 'signed_in' })
    }, [email, signedUpAt])
    useReportAccountCreated({ userId, email, signedUpAt, contentName: 'white_label' })
    const [session, setSession] = useState<PaymentSession | null>(null)
    const [loaded, setLoaded] = useState<LoadedPayment | null>(null)
    return (
        <StartView
            {...view}
            charge={loaded?.charge ?? null}
            payment={
                <StepTransition stepKey={session?.sessionId ?? 'preparing'} direction={0}>
                    {session ? (
                        <StripeCheckoutProvider key={session.sessionId} clientSecret={session.clientSecret}>
                            <StripePaymentFields />
                            <CheckoutHandle onLoaded={setLoaded} />
                        </StripeCheckoutProvider>
                    ) : (
                        <StripePaymentFieldsSkeleton />
                    )}
                </StepTransition>
            }
            onContinue={async (values, look, currency) => {
                const key = sessionKey(values, look, currency)
                if (session?.key === key) return { ok: true }
                setLoaded(null)
                setSession(null)
                const result = await startOrganizationAction(startForm(values, look, currency))
                if (!result.ok) return result
                reportAdConversion(result.adConversion)
                track('white_label_start_submitted', { workspaces: values.workspaces, trial: values.trial, logo: !!look.icon, color: colorChoice(look.color) })
                setSession({ key, clientSecret: result.clientSecret, sessionId: result.sessionId })
                return { ok: true }
            }}
            onAcceptTerms={async () => (session ? acceptOrganizationTermsAction(session.sessionId) : { ok: false })}
            onStart={async (_values, { email: payerEmail }) => {
                if (!session || !loaded) return { ok: false }
                const result = await loaded.confirm(payerEmail)
                if (!result.ok) return result
                window.location.assign(`${START_DONE_PATH}?${new URLSearchParams({ session_id: session.sessionId })}`)
                return result
            }}
        />
    )
}

// The first swatch is picked from the start: only another one, or none, says the agency chose.
const colorChoice = (color: string | null): 'default' | 'picked' | 'none' => (color === null ? 'none' : color === DEFAULT_BRAND_COLOR ? 'default' : 'picked')

// What the session was opened with: the same details reuse it, others open a new one.
type PaymentSession = { key: string; clientSecret: string; sessionId: string }

const sessionKey = ({ name, workspaces, trial }: StartValues, { color, icon }: StartLook, currency: Currency) => JSON.stringify([currency, name, workspaces, trial, color, icon && [icon.name, icon.size, icon.lastModified]])

function startForm({ name, workspaces, trial }: StartValues, { color, icon }: StartLook, currency: Currency): FormData {
    const form = new FormData()
    form.set('name', name)
    form.set('workspaces', String(workspaces))
    form.set('trial', String(trial))
    form.set('currency', currency)
    if (color) form.set('color', color)
    if (icon) form.set('icon', icon)
    return form
}

// `email`: only for a session opened without one, Stripe refuses to confirm it otherwise.
type LoadedPayment = { confirm: (email: string | null) => Promise<ConsoleResult>; charge: StripeCharge }

// The button is in the page's header, outside the Stripe provider: this hands it the provider's confirm,
// and Stripe's own amounts, which take the tax in once the address is typed. `useCheckout` builds a new
// object on every render: the effect follows the amounts alone, and confirm reads the latest session.
function CheckoutHandle({ onLoaded }: { onLoaded: (payment: LoadedPayment | null) => void }) {
    const checkout = useCheckout()
    const loaded = checkout.type === 'success' ? checkout.checkout : null
    const latest = useRef(loaded)
    useEffect(() => {
        latest.current = loaded
    })
    const todayCents = loaded?.total.total.minorUnitsAmount ?? null
    const nextCents = loaded?.recurring?.dueNext.total.minorUnitsAmount ?? null
    const trialEnd = loaded?.recurring?.trial?.trialEnd ?? null
    useEffect(() => {
        if (todayCents === null) return onLoaded(null)
        onLoaded({
            charge: { todayCents, nextCents, trialEnd: trialEnd ? new Date(trialEnd * 1000) : null },
            confirm: async email => {
                const session = latest.current
                if (!session) return { ok: false }
                const result = await session.confirm({ redirect: 'if_required', ...(email ? { email } : {}) })
                return result.type === 'error' ? { ok: false, error: result.error.message } : { ok: true }
            },
        })
    }, [todayCents, nextCents, trialEnd, onLoaded])
    return null
}

// A page of the sign-up that is not the form: one message and what to do next, centered.
function StartFrame({ closeHref, children }: { closeHref: string; children: ReactNode }) {
    const t = useTranslations('organization.start')
    return (
        <div className="flex h-dvh flex-col bg-card text-foreground">
            <header className="shrink-0 border-b border-border pt-[env(safe-area-inset-top)]">
                <div className="flex h-14 items-center gap-3 px-3 sm:px-5">
                    <Button variant="ghost" size="icon" asChild>
                        <Link href={closeHref} aria-label={t('close')}>
                            <XIcon />
                        </Link>
                    </Button>
                    <Logo aria-hidden className="size-6 shrink-0" />
                    <p className="min-w-0 flex-1 truncate text-sm font-medium">{t('title')}</p>
                </div>
            </header>
            <main className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-4 py-10 sm:items-center sm:py-14">
                <div className="w-full max-w-md space-y-6">{children}</div>
            </main>
        </div>
    )
}

export function OwnedView({ name, closeHref }: { name: string; closeHref: string }) {
    const t = useTranslations('organization.start.owned')
    return (
        <StartFrame closeHref={closeHref}>
            <h1 className="text-3xl font-medium tracking-tight text-balance break-words">{t('title', { name })}</h1>
            <p className="text-sm text-muted-foreground text-pretty">{t('description')}</p>
            <Button asChild>
                <Link href={CONSOLE_HOME}>{t('open')}</Link>
            </Button>
        </StartFrame>
    )
}

export type StartDoneState = 'pending' | 'slow' | 'canceled' | 'trialUsed' | 'failed'

// Back from Stripe. `pending` while the organization is being opened, `slow` past the time it
// normally takes, `canceled` for a payment left, `trialUsed` for a card that already had its trial,
// `failed` for a check that keeps failing.
export function StartDoneView({ state, retryHref, closeHref }: { state: StartDoneState; retryHref: string; closeHref: string }) {
    const t = useTranslations('organization.startDone')
    if (state === 'canceled' || state === 'trialUsed')
        return (
            <StartFrame closeHref={closeHref}>
                <h1 className="text-3xl font-medium tracking-tight text-balance">{t(`${state}.title`)}</h1>
                <p className="text-sm text-muted-foreground text-pretty">{t(`${state}.description`)}</p>
                <Button asChild>
                    <Link href={retryHref}>{t(`${state}.back`)}</Link>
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
                                <a href="mailto:help@rerun.build" className="underline underline-offset-4">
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

const POLL_MS = 2_000
const SLOW_POLL_MS = 10_000
const SLOW_AFTER_MS = 30_000
const MAX_FAILURES = 5

// Asks the server every two seconds, then every ten once it is slow; the server opens the organization
// itself as soon as Stripe says the payment went through, without waiting for the webhook. A check that
// keeps failing stops asking: the page says to reload.
export function StartDoneScreen({ sessionId, initial, retryHref: initialRetryHref, closeHref }: { sessionId: string; initial: 'pending' | 'canceled' | 'trialUsed'; retryHref: string; closeHref: string }) {
    const [state, setState] = useState<StartDoneState>(initial)
    const [retryHref, setRetryHref] = useState(initialRetryHref)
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
            if (result?.ok && result.state === 'canceled') return setState('canceled')
            if (result?.ok && result.state === 'trialUsed') {
                setRetryHref(startWithoutTrialPath(result.workspaces))
                return setState('trialUsed')
            }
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
    return <StartDoneView state={state} retryHref={retryHref} closeHref={closeHref} />
}
