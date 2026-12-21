'use client'

import { track } from '@rerun/analytics/client'
import type { StoreProvider } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'

import { getLifetimeBillingStateAction, getSubscriptionStateAction } from '@/ee/actions/billing.actions'
import type { SubscriptionState } from '@/ee/services/billing'
import type { LifetimeBillingState } from '@/ee/services/lifetime-addons.service'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { checkoutRouteFor, trialOffer, type CheckoutRoute, type CheckoutVariant } from '@/ee/lib/billing/checkout-variant'
import { CreditCardIcon, FileTextIcon, RefreshCwIcon } from '@/lib/icons'
import { isSubscriptionEntitled, offersPastInvoices } from '@/ee/lib/billing/entitlement'
import { isChargedInvoice } from '@/ee/lib/billing/invoice-items'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { AGENT_LIMIT_TRIGGER, useBillingStore, type BillingHighlight } from '@/stores/billing.store'
import { hasPendingStart, useOnboardingStore } from '@/stores/onboarding.store'
import { useSettingsStore } from '@/stores/settings.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

import { CancelSubscriptionDialog } from '../cancel-subscription/CancelSubscriptionDialog'
import { CheckoutDialog } from './CheckoutDialog'
import { CreditPane, type CreditPurchased } from './CreditPane'
import { useInvoices } from './invoices'
import { SuccessPanel } from './parts'
import { StorePlan } from './StorePlan'
import { BillingTiles, BillingTilesSkeleton } from './tiles/BillingTiles'
import { LifetimeTiles } from './tiles/LifetimeTiles'
import { InvoicesPanel } from './tiles/PaymentPanels'
import { TilesFrame } from './tiles/TilesFrame'
import type { View } from './tiles/views'

// What the page shows, decided when it opens and held while it stays: a payment rewrites the
// workspace through the webhook, and re-deciding then would swap the success panel for the next
// screen under the user's eyes.
type Resolved = { kind: 'loading' } | { kind: 'checkout'; route: CheckoutRoute } | { kind: 'plan' } | { kind: 'lifetime' } | { kind: 'credit'; route: CheckoutRoute } | { kind: 'store'; provider: StoreProvider } | { kind: 'error' }

// Opened from a button about credit or referrals, the page starts on that page.
const HIGHLIGHT_VIEW: Partial<Record<BillingHighlight, View>> = { credit_pack: 'credits', referrals: 'referral', machine: 'machine', storage_pack: 'machine' }

// `auto`: what the request asked for, the credit or the checkout.
type Overlay = 'auto' | 'checkout' | null

const closeSettings = () => useSettingsStore.getState().setOpen(false)

// The Billing page of the Settings dialog, where every openBilling() of an admin lands. A plan that
// is paid or on a card trial, and a lifetime deal, are managed in tiles on the page. A workspace
// with no plan to manage is sold one by the checkout, a dialog over the page: Rerun credit is sold
// to every workspace, and one with no paid plan buys it from a dialog of its own.
export function BillingPage() {
    const t = useTranslations('billing')
    const { workspace } = useSession()
    const highlightAddon = useBillingStore(s => s.highlightAddon)
    const trigger = useBillingStore(s => s.trigger)
    const { access } = useWorkspaceAccess()
    const parked = useOnboardingStore(s => hasPendingStart(s))
    const [state, setState] = useState<SubscriptionState | null>(null)
    const [lifetimeState, setLifetimeState] = useState<LifetimeBillingState | null>(null)
    const [resolved, setResolved] = useState<Resolved>({ kind: 'loading' })
    const [cancelOpen, setCancelOpen] = useState(false)
    // Decided at opening too: the checkout creates the Stripe customer of a workspace that had none,
    // and the link would then pop in on a list with nothing to download.
    const [pastInvoicesOffered, setPastInvoicesOffered] = useState(false)
    const [invoicesOpen, setInvoicesOpen] = useState(false)
    // Asked from elsewhere in the app (a pill, a limit, a banner): what it asked for opens at once,
    // and closing it leaves the Settings it came through. Reached from the list, nothing opens alone.
    const [asked] = useState(() => useBillingStore.getState().trigger !== null)
    const [overlay, setOverlay] = useState<Overlay>(asked ? 'auto' : null)

    // What the request highlights holds while the page stays, and is dropped once it is left.
    useEffect(
        () =>
            useSettingsStore.subscribe(settings => {
                if (!settings.open || settings.page !== 'billing') useBillingStore.getState().setOpen(false)
            }),
        []
    )

    const entitled = isSubscriptionEntitled(workspace?.subscription_status)
    // A trial waits for its card to know whether it lands on the tiles or on the checkout. A lifetime
    // deal always opens its tiles.
    const tilesCertain = isLifetimePlan(workspace) || (entitled && workspace?.subscription_status !== 'trialing')

    // `offer` is forced once the server refused a trial the browser thought was still there.
    const resolve = useCallback(
        (subscription: SubscriptionState | null, offer = trialOffer(workspace)) => {
            const route = checkoutRouteFor({
                status: workspace?.subscription_status,
                offer,
                paused: access === 'paused',
                hasPendingStart: parked,
                trigger,
                hasStripePlan: !!subscription,
                hasPaymentMethod: !!subscription?.hasPaymentMethod,
            })
            setResolved(route ? { kind: 'checkout', route } : { kind: 'plan' })
            return route
        },
        [workspace, access, parked, trigger]
    )

    // A failed read keeps the state already shown: dropping it would leave the tiles nothing to draw
    // but their skeleton.
    const loadState = useCallback(async () => {
        const result = await getSubscriptionStateAction()
        if (result.ok) setState(result.state)
        return result
    }, [])

    const loadLifetimeState = useCallback(async () => {
        const result = await getLifetimeBillingStateAction()
        if (result.ok) setLifetimeState(result.state)
        return result
    }, [])

    // An entitled workspace whose Stripe read failed is not one without a plan: deciding on nothing
    // would offer a paying customer to subscribe.
    const decide = useCallback(async () => {
        // Paid once, outside Stripe: no plan to sell, since a Pro subscription would overwrite the
        // lifetime one and cancelling it later would take the lifetime access away. Credit and app
        // slots are still sold, apart from the plan.
        if (isLifetimePlan(workspace)) {
            setResolved({ kind: 'loading' })
            const read = await loadLifetimeState()
            setResolved({ kind: read.ok ? 'lifetime' : 'error' })
            track('paywall_viewed', { trigger: trigger ?? 'manual', addon_shown: highlightAddon ?? undefined, variant: 'lifetime' })
            return
        }
        // Bought in the mobile app, through its store: only the store changes or cancels it, and Stripe,
        // which holds nothing of it, is not asked. Credit is still sold beside it.
        if (workspace && isStoreBilled(workspace)) {
            setResolved({ kind: 'store', provider: workspace.billing_provider as StoreProvider })
            track('paywall_viewed', { trigger: trigger ?? 'manual', addon_shown: highlightAddon ?? undefined, variant: 'store' })
            return
        }
        setResolved({ kind: 'loading' })
        setPastInvoicesOffered(offersPastInvoices(workspace))
        const read = entitled ? await loadState() : null
        if (read && !read.ok) {
            setResolved({ kind: 'error' })
            return
        }
        const route = resolve(read?.state ?? null)
        const credit = !!route && highlightAddon === 'credit_pack'
        if (route && credit) setResolved({ kind: 'credit', route })
        track('paywall_viewed', { trigger: trigger ?? 'manual', addon_shown: highlightAddon ?? undefined, variant: credit ? 'credit' : (route?.variant ?? 'plan') })
    }, [workspace, entitled, loadState, loadLifetimeState, resolve, trigger, highlightAddon])

    const decided = useRef(false)
    useEffect(() => {
        if (decided.current || !workspace) return
        decided.current = true
        void decide()
    }, [workspace, decide])

    const reload = useCallback(async () => {
        await loadState()
    }, [loadState])

    // Set once the checkout changed the plan: back on the page, a plan just paid for is managed here
    // rather than sold again. Closed without buying, the page stays as it is.
    const changed = useRef(false)
    const closeOverlay = () => {
        if (asked) return closeSettings()
        setOverlay(null)
        if (!changed.current) return
        changed.current = false
        void decide()
    }

    // A payment whose entitlement landed after the checkout stopped waiting for it: the page decides
    // again once it does, unless a dialog is still over it, whose closing does.
    const wasEntitled = useRef(entitled)
    useEffect(() => {
        const became = entitled && !wasEntitled.current
        wasEntitled.current = entitled
        if (became && decided.current && !overlay) void decide()
    }, [entitled, overlay, decide])

    // A workspace sold a plan: the checkout, or the credit a workspace with no paid plan buys apart. A
    // card trial is managed in its tiles, the credit dialog over them.
    const route = resolved.kind === 'checkout' || resolved.kind === 'credit' ? resolved.route : null
    const tilesBehind = route?.variant === 'trial_card' && !!state
    const sold = !!route && !tilesBehind

    return (
        <>
            {resolved.kind === 'loading' ? (
                tilesCertain ? (
                    <BillingTilesSkeleton />
                ) : (
                    <NoPlanSkeleton />
                )
            ) : resolved.kind === 'lifetime' && lifetimeState ? (
                <LifetimeTiles
                    state={lifetimeState}
                    highlightAddon={highlightAddon}
                    onChanged={async () => {
                        await loadLifetimeState()
                    }}
                    onConnectAi={() => {
                        closeSettings()
                        useWorkspaceSettingsStore.getState().openAiProviders()
                    }}
                />
            ) : resolved.kind === 'store' && workspace ? (
                <StorePlan provider={resolved.provider} workspace={workspace} onBuyCredit={() => setOverlay('checkout')} />
            ) : resolved.kind === 'error' ? (
                <EmptyState
                    icon={CreditCardIcon}
                    title={t('dialog.error.title')}
                    description={t('dialog.error.description')}
                    action={
                        <Button size="sm" variant="outline" onClick={() => void decide()}>
                            <RefreshCwIcon className="size-3.5" /> {t('dialog.error.retry')}
                        </Button>
                    }
                />
            ) : tilesBehind && state ? (
                <BillingTiles state={state} initialView={trigger === AGENT_LIMIT_TRIGGER ? 'plan' : 'home'} onChanged={reload} />
            ) : sold && route ? (
                invoicesOpen ? (
                    <PastInvoices onBack={() => setInvoicesOpen(false)} />
                ) : (
                    <NoPlan variant={route.variant} onChoose={() => setOverlay('checkout')} onOpenInvoices={pastInvoicesOffered ? () => setInvoicesOpen(true) : undefined} />
                )
            ) : state ? (
                <BillingTiles state={state} initialView={(highlightAddon && HIGHLIGHT_VIEW[highlightAddon]) || 'home'} onChanged={reload} />
            ) : (
                <BillingTilesSkeleton />
            )}
            {(resolved.kind === 'credit' && overlay === 'auto') || (resolved.kind === 'store' && (overlay === 'checkout' || (overlay === 'auto' && highlightAddon === 'credit_pack'))) ? (
                <Dialog open onOpenChange={next => !next && closeOverlay()}>
                    <CreditPurchaseShell onClose={closeOverlay} />
                </Dialog>
            ) : (
                sold &&
                route &&
                overlay && (
                    <Dialog open onOpenChange={next => !next && closeOverlay()}>
                        <CheckoutDialog
                            key={`${route.variant}:${route.payment}`}
                            route={route}
                            state={state}
                            onClose={closeOverlay}
                            onCancelTrial={() => setCancelOpen(true)}
                            onChanged={() => {
                                changed.current = true
                                void reload()
                            }}
                            onTrialRefused={() => resolve(state, 'paid')}
                            onOpenInvoices={
                                pastInvoicesOffered
                                    ? () => {
                                          setOverlay(null)
                                          setInvoicesOpen(true)
                                      }
                                    : undefined
                            }
                        />
                    </Dialog>
                )
            )}
            <CancelSubscriptionDialog open={cancelOpen} onOpenChange={setCancelOpen} onChanged={() => void reload()} />
        </>
    )
}

// The offer of each checkout, as the page names it behind the dialog. The subtitles of a trial to
// start or under way need the price and the dates only the checkout works out, and a trial whose credit
// ran out reads like any trial ended early.
const NO_PLAN_COPY: Record<CheckoutVariant, { copy: 'noPlan' | 'complimentary' | 'paused' | 'template' | 'trialCardless'; subtitle: true } | { copy: 'startTrial' | 'trialCard'; subtitle: false }> = {
    no_plan: { copy: 'noPlan', subtitle: true },
    complimentary: { copy: 'complimentary', subtitle: true },
    paused: { copy: 'paused', subtitle: true },
    template: { copy: 'template', subtitle: true },
    trial_cardless: { copy: 'trialCardless', subtitle: true },
    credit_locked: { copy: 'trialCardless', subtitle: true },
    start_trial: { copy: 'startTrial', subtitle: false },
    trial_card: { copy: 'trialCard', subtitle: false },
}

// Behind the checkout, a workspace with no plan to manage: the offer that fits it, and the invoices of a
// plan that is over.
function NoPlan({ variant, onChoose, onOpenInvoices }: { variant: CheckoutVariant; onChoose: () => void; onOpenInvoices?: () => void }) {
    const t = useTranslations('billing.checkout')
    const offer = NO_PLAN_COPY[variant]
    return (
        <EmptyState
            icon={CreditCardIcon}
            title={t(`variants.${offer.copy}.title`)}
            description={offer.subtitle ? t(`variants.${offer.copy}.subtitle`) : undefined}
            className="min-h-80"
            action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button size="sm" onClick={onChoose}>
                        {t(`variants.${offer.copy}.cta`)}
                    </Button>
                    {onOpenInvoices && (
                        <Button size="sm" variant="ghost" onClick={onOpenInvoices}>
                            <FileTextIcon className="size-3.5" /> {t('pastInvoices')}
                        </Button>
                    )}
                </div>
            }
        />
    )
}

function NoPlanSkeleton() {
    return (
        <div className="flex min-h-80 flex-col items-center justify-center gap-3 p-6">
            <Skeleton className="size-10 rounded-lg" />
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-56" />
            <Skeleton className="mt-1 h-8 w-28" />
        </div>
    )
}

function CreditPurchaseShell({ onClose }: { onClose: () => void }) {
    const t = useTranslations('billing')
    const { refreshWorkspace } = useSession()
    const [success, setSuccess] = useState<CreditPurchased | null>(null)
    return (
        <DialogContent aria-describedby={undefined} className="flex max-h-[calc(100dvh_-_2rem)] flex-col overflow-y-auto bg-popover sm:max-w-md">
            <DialogTitle className="sr-only">{t('plan.credit.title')}</DialogTitle>
            {success ? (
                <SuccessPanel title={success.title} body={success.body} cta={t('plan.success.done')} onDone={onClose} />
            ) : (
                <CreditPane
                    onDone={async next => {
                        await refreshWorkspace()
                        setSuccess(next)
                    }}
                />
            )}
        </DialogContent>
    )
}

// The invoices of a plan that is over. Read only once opened: server actions run one at a time, and
// a read at the checkout's opening would hold back its payment form.
function PastInvoices({ onBack }: { onBack: () => void }) {
    const t = useTranslations('billing')
    const invoices = useInvoices()
    return (
        <TilesFrame header={{ key: 'invoices', icon: FileTextIcon, title: t('tiles.pages.invoices.title'), description: t('tiles.pages.invoices.description'), backLabel: t('dialog.title'), onBack }} stepKey="invoices" depth={1}>
            <InvoicesPanel state={{ status: 'canceled' }} data={{ invoices: invoices?.filter(isChargedInvoice) ?? null }} />
        </TilesFrame>
    )
}
