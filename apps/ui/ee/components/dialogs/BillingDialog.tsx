'use client'

import { track } from '@rerun/analytics/client'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useRef, useState } from 'react'

import { getLifetimeBillingStateAction, getSubscriptionStateAction } from '@/ee/actions/billing.actions'
import type { SubscriptionState } from '@/ee/services/billing'
import type { LifetimeBillingState } from '@/ee/services/lifetime-addons.service'
import { useWorkspaceManager } from '@/components/brand/useWorkspaceManager'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Skeleton } from '@/components/ui/skeleton'
import { useCan } from '@/hooks/useBoxAccess'
import { useWorkspaceAccess } from '@/hooks/useWorkspaceAccess'
import { checkoutRouteFor, trialOffer, type CheckoutRoute } from '@/ee/lib/billing/checkout-variant'
import { CreditCardIcon, FileTextIcon, RefreshCwIcon } from '@/lib/icons'
import { isSubscriptionEntitled, offersPastInvoices } from '@/ee/lib/billing/entitlement'
import { isChargedInvoice } from '@/ee/lib/billing/invoice-items'
import { useCreditCheckoutReturn } from '@/ee/lib/billing/useCreditCheckoutReturn'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { AGENT_LIMIT_TRIGGER, useBillingStore, type BillingHighlight } from '@/stores/billing.store'
import { hasPendingStart, useOnboardingStore } from '@/stores/onboarding.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useSession } from '@/supabase/session/SessionProvider'

import { BillingDialogShell } from './billing/BillingDialogShell'
import { CheckoutDialog } from './billing/CheckoutDialog'
import { CreditPane, type CreditPurchased } from './billing/CreditPane'
import { useInvoices } from './billing/InvoicesPane'
import { ManagedCreditDialog } from './billing/ManagedCreditDialog'
import { SuccessPanel } from './billing/parts'
import { BillingTilesDialog, BillingTilesSkeleton } from './billing/tiles/BillingTilesDialog'
import { LifetimeTilesDialog } from './billing/tiles/LifetimeTilesDialog'
import { InvoicesPanel } from './billing/tiles/PaymentPanels'
import { TilesFrame } from './billing/tiles/TilesFrame'
import type { View } from './billing/tiles/views'
import { CancelSubscriptionDialog } from './cancel-subscription/CancelSubscriptionDialog'

// What the dialog shows, decided when it opens and held until it closes: a payment rewrites the
// workspace through the webhook, and re-deciding then would swap the success panel for the next
// dialog under the user's eyes.
type Resolved = { kind: 'loading' } | { kind: 'checkout'; route: CheckoutRoute } | { kind: 'plan' } | { kind: 'lifetime' } | { kind: 'credit' } | { kind: 'error' }

// Opened from a button about credit or referrals, the dialog starts on that page.
const HIGHLIGHT_VIEW: Partial<Record<BillingHighlight, View>> = { credit_pack: 'credits', referrals: 'referral', machine: 'machine', storage_pack: 'machine' }

// Every openBilling() lands here. Two dialogs: the checkout, which sells a plan, and the billing
// tiles, which manage one that is paid or on a card trial. Rerun credit is sold to every workspace:
// one with no paid plan to manage buys it from a dialog of its own.
export function BillingDialog() {
    const { workspace, role } = useSession()
    const canPay = useCan('workspace.billing')
    const manager = useWorkspaceManager()
    const managed = manager !== null
    const { open, highlightAddon, trigger, setOpen } = useBillingStore()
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
    useCreditCheckoutReturn()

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
        [workspace, access, parked, trigger],
    )

    // A failed read keeps the state already shown: dropping it would leave the plan dialog nothing
    // to draw but its skeleton.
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
        setResolved({ kind: 'loading' })
        setPastInvoicesOffered(offersPastInvoices(workspace))
        const read = entitled ? await loadState() : null
        if (read && !read.ok) {
            setResolved({ kind: 'error' })
            return
        }
        const route = resolve(read?.state ?? null)
        const credit = !!route && highlightAddon === 'credit_pack'
        if (credit) setResolved({ kind: 'credit' })
        track('paywall_viewed', { trigger: trigger ?? 'manual', addon_shown: highlightAddon ?? undefined, variant: credit ? 'credit' : (route?.variant ?? 'plan') })
    }, [workspace, entitled, loadState, loadLifetimeState, resolve, trigger, highlightAddon])

    const opened = useRef(false)
    useEffect(() => {
        if (!open) {
            opened.current = false
            return
        }
        if (opened.current || managed || !workspace || !canPay) return
        opened.current = true
        void decide()
    }, [open, managed, workspace, canPay, decide])

    const reload = useCallback(async () => {
        await loadState()
    }, [loadState])

    const close = () => setOpen(false)
    const changeOpen = (next: boolean) => {
        if (!next) setInvoicesOpen(false)
        setOpen(next)
    }

    return (
        <Dialog open={open} onOpenChange={changeOpen}>
            {manager ? (
                <ManagedCreditDialog manager={manager} canPause={canPay} />
            ) : role && !canPay ? (
                <AdminOnlyShell onClose={close} />
            ) : resolved.kind === 'loading' ? (
                tilesCertain ? <BillingTilesSkeleton /> : <LoadingShell />
            ) : resolved.kind === 'lifetime' && lifetimeState ? (
                <LifetimeTilesDialog
                    state={lifetimeState}
                    highlightAddon={highlightAddon}
                    onChanged={async () => {
                        await loadLifetimeState()
                    }}
                    onConnectAi={() => {
                        close()
                        useWorkspaceSettingsStore.getState().openAiProviders()
                    }}
                />
            ) : resolved.kind === 'credit' ? (
                <CreditPurchaseShell onClose={close} />
            ) : resolved.kind === 'error' ? (
                <ErrorShell onRetry={() => void decide()} />
            ) : resolved.kind === 'checkout' && resolved.route.variant === 'trial_card' && state ? (
                <BillingTilesDialog state={state} initialView={trigger === AGENT_LIMIT_TRIGGER ? 'plan' : 'home'} onChanged={reload} />
            ) : resolved.kind === 'checkout' && invoicesOpen ? (
                <PastInvoicesShell onBack={() => setInvoicesOpen(false)} />
            ) : resolved.kind === 'checkout' ? (
                <CheckoutDialog
                    key={`${resolved.route.variant}:${resolved.route.payment}`}
                    route={resolved.route}
                    state={state}
                    onClose={close}
                    onCancelTrial={() => setCancelOpen(true)}
                    onChanged={() => void reload()}
                    onTrialRefused={() => resolve(state, 'paid')}
                    onOpenInvoices={pastInvoicesOffered ? () => setInvoicesOpen(true) : undefined}
                />
            ) : state ? (
                <BillingTilesDialog state={state} initialView={(highlightAddon && HIGHLIGHT_VIEW[highlightAddon]) || 'home'} onChanged={reload} />
            ) : (
                <BillingTilesSkeleton />
            )}
            <CancelSubscriptionDialog open={cancelOpen} onOpenChange={setCancelOpen} onChanged={() => void reload()} />
        </Dialog>
    )
}

// Every upgrade, top-up and trial button of the app lands here, so a member is told once, in place,
// rather than refused by the server after a click.
function AdminOnlyShell({ onClose }: { onClose: () => void }) {
    const t = useTranslations('billing.dialog')
    return (
        <DialogContent aria-describedby={undefined} className="bg-popover sm:max-w-md">
            <DialogTitle className="sr-only">{t('title')}</DialogTitle>
            <EmptyState
                icon={CreditCardIcon}
                title={t('adminOnly.title')}
                description={t('adminOnly.description')}
                action={
                    <Button size="sm" variant="outline" onClick={onClose}>
                        {t('adminOnly.gotIt')}
                    </Button>
                }
            />
        </DialogContent>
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

// The invoices of a plan that is over, reached from the checkout and back to it. Read only once
// opened: server actions run one at a time, and a read at the checkout's opening would hold back its
// payment form.
function PastInvoicesShell({ onBack }: { onBack: () => void }) {
    const t = useTranslations('billing')
    const invoices = useInvoices()
    return (
        <TilesFrame header={{ key: 'invoices', icon: FileTextIcon, title: t('tiles.pages.invoices.title'), description: t('tiles.pages.invoices.description'), backLabel: t('dialog.title'), onBack }} stepKey="invoices" depth={1}>
            <InvoicesPanel state={{ status: 'canceled' }} data={{ invoices: invoices?.filter(isChargedInvoice) ?? null }} />
        </TilesFrame>
    )
}

function ErrorShell({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('billing.dialog')
    return (
        <DialogContent aria-describedby={undefined} className="bg-popover sm:max-w-md">
            <DialogTitle className="sr-only">{t('title')}</DialogTitle>
            <EmptyState
                icon={CreditCardIcon}
                title={t('error.title')}
                description={t('error.description')}
                action={
                    <Button size="sm" variant="outline" onClick={onRetry}>
                        <RefreshCwIcon className="size-3.5" /> {t('error.retry')}
                    </Button>
                }
            />
        </DialogContent>
    )
}

function LoadingShell() {
    const t = useTranslations('billing.dialog')
    return (
        <BillingDialogShell
            title={t('title')}
            left={
                <div className="flex flex-col gap-4">
                    <Skeleton className="h-5 w-28" />
                    <Skeleton className="h-10 w-64" />
                    <Skeleton className="h-4 w-80" />
                    <Skeleton className="mt-10 h-8 w-48" />
                    <Skeleton className="h-72 w-full rounded-2xl" />
                </div>
            }
            right={
                <div className="flex flex-1 flex-col gap-4">
                    <Skeleton className="h-12 w-48" />
                    <Skeleton className="h-40 w-full" />
                    <Skeleton className="mt-auto h-11 w-full" />
                </div>
            }
        />
    )
}
