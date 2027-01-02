'use client'

import { CurrencyProvider } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { useEnabledPaidApps } from '@/components/layout/FeatureFlagsProvider'
import { Skeleton } from '@/components/ui/skeleton'
import { changePlanCurrencyAction } from '@/ee/actions/billing.actions'
import { isChargedInvoice } from '@/ee/lib/billing/invoice-items'
import type { BillingInterval } from '@/ee/lib/billing/plans'
import type { SubscriptionState } from '@/ee/services/billing'
import { SLOT_APP_SLUGS } from '@rerun/contracts'
import { BarChart3, Building2, CoinsIcon, CreditCardIcon, FileTextIcon, Grid2x2Icon, ServerIcon, TriangleAlertIcon } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'

import type { CancelFlowHeader } from '../../cancel-subscription/CancelFlow'
import { appSlotsOf, useAppSlots } from '../app-slots'
import { useCreditUsage } from '../credit-usage/useCreditUsage'
import { useInvoices } from '../invoices'
import { SuccessPanel } from '../parts'
import { useReferrals } from '../referrals/useReferrals'
import { useInvoiceCurrency } from '../useInvoiceCurrency'
import { daysLeft } from './account'
import { AppsPanel } from './AppsPanel'
import { CancelFlowPanel, CancelPanel } from './CancelPanels'
import { CreditsPanel, UsagePanel } from './CreditsPanels'
import { Home } from './Home'
import { BusinessPanel, CardPanel, InvoicesPanel, PaymentPanel } from './PaymentPanels'
import { MachinePanel } from './MachinePanel'
import { PlanPanel } from './PlanPanel'
import { TilesFrame, type TilesHeader } from './TilesFrame'
import type { MachineDraft } from './useMachineChange'
import type { PanelProps, Success, TilesData, View } from './views'

type Header = TilesHeader

// A page reached from another page goes back to it rather than to the home. The cancellation is reached
// from the home and from Manage plan, and goes back to the one it was opened from.
const PARENT: Partial<Record<View, View>> = { usage: 'credits', card: 'payment', business: 'payment', cancelFlow: 'cancel' }

type CancelOrigin = 'home' | 'plan'
// A card changed from the Plan or the Machine page goes back to it, what was picked there still set.
type CardOrigin = 'payment' | 'machine' | 'plan'

function depthOf(view: View, cancelDepth: number, cancelFrom: CancelOrigin): number {
    const cancelPageDepth = cancelFrom === 'plan' ? 2 : 1
    if (view === 'home') return 0
    if (view === 'cancel') return cancelPageDepth
    if (view === 'cancelFlow') return cancelPageDepth + 1 + cancelDepth
    return PARENT[view] ? 2 : 1
}

export function usePageHeader(view: Exclude<View, 'home' | 'cancelFlow'>, state: Pick<SubscriptionState, 'status' | 'card'>): Header {
    const t = useTranslations('billing.tiles.pages')
    const trial = state.status === 'trialing'
    const billing = t('billing')
    switch (view) {
        case 'plan':
            return { icon: <BrandLogo size="md" />, title: trial ? t('plan.trialTitle') : t('plan.title'), description: trial ? t('plan.trialDescription') : t('plan.description'), backLabel: billing }
        case 'credits':
            return { icon: CoinsIcon, title: t('credits.title'), description: trial ? t('credits.trialDescription') : t('credits.description'), backLabel: billing }
        case 'usage':
            return { icon: BarChart3, title: t('usage.title'), description: t('usage.description'), backLabel: t('credits.title') }
        case 'machine':
            return { icon: ServerIcon, title: t('machine.title'), description: t('machine.description'), backLabel: billing }
        case 'apps':
            return { icon: Grid2x2Icon, title: t('apps.title'), description: t('apps.description'), backLabel: billing }
        case 'payment':
            return { icon: CreditCardIcon, title: t('payment.title'), description: t('payment.description'), backLabel: billing }
        case 'card':
            return { icon: CreditCardIcon, title: state.status === 'past_due' ? t('card.payTitle') : state.card ? t('card.replaceTitle') : t('card.addTitle'), description: t('card.description'), backLabel: t('payment.title') }
        case 'business':
            return { icon: Building2, title: t('business.title'), description: t('business.description'), backLabel: t('payment.title') }
        case 'invoices':
            return { icon: FileTextIcon, title: t('invoices.title'), description: t('invoices.description'), backLabel: billing }
        case 'cancel':
            return { icon: TriangleAlertIcon, title: trial ? t('cancel.trialTitle') : t('cancel.title'), description: t('cancel.description'), backLabel: billing }
    }
}

function useHomeHeader(): Header {
    const t = useTranslations('billing.tiles.pages.home')
    return { icon: CreditCardIcon, title: t('title'), description: t('description') }
}

// The billing of a workspace with a plan to manage: a home of tiles, and a page for each thing it
// changes, sliding in under the header of Settings, which goes back.
export function BillingTiles({ state, initialView = 'home', onChanged }: { state: SubscriptionState; initialView?: View; onChanged: () => Promise<void> }) {
    const t = useTranslations('billing')
    const { workspace, refreshWorkspace } = useSession()
    const [view, setView] = useState<View>(initialView)
    const [success, setSuccess] = useState<Success | null>(null)
    const [cancelHeader, setCancelHeader] = useState<CancelFlowHeader | null>(null)
    const [cancelFrom, setCancelFrom] = useState<CancelOrigin>('home')
    const [cardFrom, setCardFrom] = useState<CardOrigin>('payment')
    const [planDraft, setPlanDraft] = useState<BillingInterval | null>(null)
    const [machineDraft, setMachineDraft] = useState<MachineDraft | null>(null)
    const [reloads, setReloads] = useState(0)
    const [openedAt] = useState(() => Date.now())
    const trialEndsAt = state.status === 'trialing' ? (workspace?.trial_ends_at ?? null) : null

    const enabledApps = useEnabledPaidApps()
    const currentSlots = appSlotsOf(state.quantities)
    const apps = SLOT_APP_SLUGS.filter(slug => enabledApps.includes(slug) || currentSlots[slug] > 0)
    const invoices = useInvoices(reloads)
    const data: TilesData = {
        credit: useCreditUsage(),
        invoices: invoices?.filter(isChargedInvoice) ?? null,
        referrals: useReferrals(),
        apps,
        appSlots: useAppSlots(apps),
        trialEndsAt,
        trialDaysLeft: trialEndsAt ? daysLeft(trialEndsAt, openedAt) : null,
    }

    const go = (next: View) => {
        if (next === 'cancelFlow') setCancelHeader(null)
        if (next === 'cancel' && view !== 'cancelFlow') setCancelFrom(view === 'plan' ? 'plan' : 'home')
        if (next === 'card') setCardFrom(view === 'machine' || view === 'plan' ? view : 'payment')
        if (next === 'plan' && view !== 'card') setPlanDraft(null)
        if (next === 'machine' && view !== 'card') setMachineDraft(null)
        setView(next)
    }
    const back = () => go(view === 'cancel' ? cancelFrom : view === 'card' ? cardFrom : (PARENT[view] ?? 'home'))
    const reload = async () => {
        await refreshWorkspace()
        await onChanged()
        setReloads(count => count + 1)
    }
    const done = async (next: Success) => {
        await reload()
        setSuccess(next)
    }
    const cardSavedForOrigin = async () => {
        await reload()
        setView(cardFrom)
    }
    const refresh = () => {
        void refreshWorkspace()
        void onChanged()
        setReloads(count => count + 1)
    }

    const homeHeader = useHomeHeader()
    const viewHeader = usePageHeader(view === 'home' ? 'plan' : view === 'cancelFlow' ? 'cancel' : view, state)
    const planHeader = usePageHeader('plan', state)
    const machineHeader = usePageHeader('machine', state)
    const origin = view === 'cancel' ? cancelFrom : view === 'card' ? cardFrom : null
    const pageHeader = origin === 'plan' ? { ...viewHeader, backLabel: planHeader.title } : origin === 'machine' ? { ...viewHeader, backLabel: machineHeader.title } : viewHeader
    const stepKey = success ? 'success' : view
    const depth = success ? depthOf(view, 0, cancelFrom) + 1 : depthOf(view, cancelHeader?.depth ?? 0, cancelFrom)
    // A page two pages down names the way to it in the header of Settings, each page of it a way back.
    const billingCrumb = { label: t('tiles.pages.billing'), onClick: () => go('home') }
    const trail =
        success || depthOf(view, 0, cancelFrom) < 2
            ? undefined
            : view === 'cancelFlow'
              ? [billingCrumb, ...(cancelFrom === 'plan' ? [{ label: planHeader.title, onClick: () => go('plan') }] : []), { label: pageHeader.title, onClick: () => go('cancel') }]
              : [billingCrumb, { label: pageHeader.backLabel ?? pageHeader.title, onClick: back }]
    // The cancellation's steps bring their own header; until the first one is read, the page's.
    const header: Header & { key: string; onBack?: () => void } =
        success || view === 'home'
            ? { ...homeHeader, key: stepKey }
            : view === 'cancelFlow'
              ? cancelHeader
                  ? { ...cancelHeader, key: `cancel:${cancelHeader.key}`, backLabel: pageHeader.title, trail }
                  : { ...pageHeader, icon: <Skeleton className="size-10 rounded-lg" />, key: 'cancel:loading', onBack: () => go('cancel'), trail }
              : { ...pageHeader, key: stepKey, onBack: back, trail }

    const invoiceCurrency = useInvoiceCurrency(state, changePlanCurrencyAction, reload)
    const props: PanelProps = { state, data, go, onBack: back, onDone: done }
    const body = success ? (
        <SuccessPanel
            title={success.title}
            body={success.body}
            rows={success.rows}
            cta={t('plan.success.done')}
            onDone={() => {
                setSuccess(null)
                setView('home')
            }}
        />
    ) : view === 'plan' ? (
        <PlanPanel {...props} draft={planDraft} onDraft={setPlanDraft} />
    ) : view === 'credits' ? (
        <CreditsPanel {...props} />
    ) : view === 'usage' ? (
        <UsagePanel {...props} />
    ) : view === 'machine' ? (
        <MachinePanel {...props} draft={machineDraft} onDraft={setMachineDraft} />
    ) : view === 'apps' ? (
        <AppsPanel {...props} />
    ) : view === 'payment' ? (
        <PaymentPanel {...props} currency={invoiceCurrency} />
    ) : view === 'card' ? (
        <CardPanel {...props} onDone={cardFrom === 'payment' ? done : cardSavedForOrigin} />
    ) : view === 'business' ? (
        <BusinessPanel {...props} />
    ) : view === 'invoices' ? (
        <InvoicesPanel {...props} />
    ) : view === 'cancel' ? (
        <CancelPanel {...props} />
    ) : view === 'cancelFlow' ? (
        <CancelFlowPanel onHeader={setCancelHeader} onLeave={go} onChanged={refresh} />
    ) : (
        <Home state={state} data={data} go={go} onDone={done} onChanged={reload} />
    )

    return (
        <CurrencyProvider currency={state.currency}>
            <TilesFrame header={header} stepKey={stepKey} depth={depth} fill={view === 'business' && !success} scrollKey={cancelHeader?.key}>
                {body}
            </TilesFrame>
        </CurrencyProvider>
    )
}

// What the page shows while the subscription is read: the home's own layout, empty.
export function BillingTilesSkeleton() {
    return (
        <div className="@container flex flex-col gap-4 p-4">
            <Skeleton className="h-20 w-full rounded-xl" />
            <div className="grid gap-3 @lg:grid-cols-2">
                {Array.from({ length: 4 }, (_, index) => (
                    <Skeleton key={index} className="h-44 w-full rounded-xl" />
                ))}
            </div>
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-28 w-full rounded-xl" />
        </div>
    )
}
