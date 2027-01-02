'use client'

import { track } from '@rerun/analytics/client'
import type { Brand, Currency } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { CurrencyPicker, CurrencyProvider } from '@rerun/ui/forms'
import { PanelList, PanelRow, TooltipDisabledReason } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { CardBrand, cardExpiry, Tile } from '@/ee/components/dialogs/billing/tiles/bits'
import { useInvoiceCurrency } from '@/ee/components/dialogs/billing/useInvoiceCurrency'
import type { AutoTopUpChange } from '@/ee/lib/billing/auto-top-up'
import { CONSOLE_NEW_WORKSPACE } from '@/ee/lib/organizations/console-routes'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'
import { CalendarIcon, CoinsIcon, CreditCardIcon, ExternalLinkIcon } from '@/lib/icons'
import { HELP_EMAIL } from '@/lib/site'

import { useHeldBy } from '../frame/WriteGuard'
import { ConsolePage, WHITE_CARD } from '../page/ConsolePage'
import { SeatsDialog, type SeatsDialogTab } from '../SeatsDialog'
import type { ConsoleResult, ConsoleWorkspace, WriteBlock } from '../types'
import { useBlockReason } from '../useBlockReason'
import type { QuoteSeats } from '../useSeatsQuote'
import { usePortal } from './BillingButtons'
import { PaymentHistory, type LoadPayments } from './PaymentHistory'
import { InvoiceSheet, PlanBand } from './PlanBand'
import { StateNotice } from './StateNotice'
import type { BillingActions } from './types'
import { useBillingFacts, type BillingFacts, type StripeBilling } from './useBillingFacts'
import type { UpcomingPayment } from './usePaymentWords'
import { WorkspacesTile } from './WorkspacesTile'

type PlanProps = {
    brand: Brand
    clients: ConsoleWorkspace[]
    viewerEmail: string | null
    block: WriteBlock | null
    actions: BillingActions
    onQuote: QuoteSeats
    onChangeSeats: (seats: number) => Promise<ConsoleResult>
    onAutoTopUp: (change: AutoTopUpChange) => Promise<ConsoleResult>
    onCurrency: (currency: Currency) => Promise<ConsoleResult>
    loadPayments: LoadPayments
}

export function BillingView({ billing, ...props }: PlanProps & { billing: OrganizationBilling }) {
    const t = useTranslations('organization.billing')
    const state = billing.mode === 'manual' ? 'manual' : billing.status
    useEffect(() => track('org_billing_viewed', { state }), [state])
    return (
        <ConsolePage title={t('title')} lead={t('lead')}>
            {billing.mode === 'manual' ? (
                <ManualBilling />
            ) : (
                <CurrencyProvider currency={billing.currency}>{billing.status === 'notStarted' ? <NotStarted brand={props.brand} billing={billing} block={props.block} /> : <Plan billing={billing} {...props} />}</CurrencyProvider>
            )}
        </ConsolePage>
    )
}

function ManualBilling() {
    const t = useTranslations('organization.billing.manual')
    return (
        <section className={`${WHITE_CARD} space-y-1 p-5 sm:p-7`}>
            <h2 className="text-lg font-semibold tracking-[-0.02em]">{t('title')}</h2>
            <p className="text-sm text-pretty text-muted-foreground">
                {t.rich('description', {
                    email: () => (
                        <a href={`mailto:${HELP_EMAIL}`} className="text-foreground underline underline-offset-4">
                            {HELP_EMAIL}
                        </a>
                    ),
                })}
            </p>
        </section>
    )
}

// Opened without a card: there is no plan, no invoice and no card to show until the first client.
function NotStarted({ brand, billing, block }: { brand: Brand; billing: StripeBilling; block: WriteBlock | null }) {
    const t = useTranslations('organization.billing.notStarted')
    const held = useHeldBy(block)
    const facts = useBillingFacts(billing)
    return (
        <div className="@container">
            <PlanBand brand={brand} billing={billing} facts={facts}>
                <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pb-3">
                    <div className="min-w-0 flex-1 basis-60 space-y-0.5">
                        <p className="text-sm font-medium">{t('title')}</p>
                        <p className="text-xs text-pretty text-muted-foreground">{t('line')}</p>
                    </div>
                    <Button asChild size="sm">
                        <Link href={CONSOLE_NEW_WORKSPACE} onClick={held.guard(() => {})}>
                            {t('action')}
                        </Link>
                    </Button>
                </div>
            </PlanBand>
        </div>
    )
}

function upcomingOf(billing: StripeBilling, facts: BillingFacts): UpcomingPayment | null {
    const due = billing.status === 'active' || billing.status === 'trialing'
    if (!due || !facts.nextChargeAt || !facts.nextInvoice) return null
    return { at: facts.nextChargeAt, cents: facts.nextInvoice.totalCents, currency: billing.currency, seats: facts.nextInvoice.seats, afterTrial: facts.trial }
}

function Plan({ brand, billing, clients, viewerEmail, block, actions, onQuote, onChangeSeats, onAutoTopUp, onCurrency, loadPayments }: PlanProps & { billing: StripeBilling }) {
    const t = useTranslations('organization.billing')
    const held = useHeldBy(block)
    const facts = useBillingFacts(billing)
    const openPortal = usePortal(actions)
    const [changing, setChanging] = useState(false)
    // Kept while the dialog leaves, so it does not change tab on its way out.
    const [tab, setTab] = useState<SeatsDialogTab>('once')
    const [openedOn, setOpenedOn] = useState(billing)
    const openSeats = (next: SeatsDialogTab) => {
        setTab(next)
        setOpenedOn(billing)
        setChanging(true)
    }
    const payNow = () => {
        track('org_billing_pay_now_clicked', { from: 'band' })
        openSeats('once')
    }
    const { status, seats } = billing
    // Its places stopped being sold while the dialog was open: it stays as it was, to show the refusal.
    const sold = billing.autoTopUp ? billing : openedOn
    // The notice at the top already says these.
    const calendar = status === 'active' || facts.trial ? facts.calendar : null

    return (
        <div className="@container flex flex-col gap-4">
            <StateNotice billing={billing} facts={facts} actions={actions} held={held} viewerEmail={viewerEmail} />
            <PlanBand
                brand={brand}
                billing={billing}
                facts={facts}
                action={
                    facts.trial && (
                        <Button variant="band" onClick={held.guard(payNow)} className="max-sm:w-full">
                            {t('payNow')}
                        </Button>
                    )
                }
            >
                <InvoiceSheet billing={billing} facts={facts} />
            </PlanBand>
            {facts.trial && <p className="px-1 text-sm text-pretty text-muted-foreground">{t('payNowLead', { count: seats })}</p>}
            <div className="grid gap-3 @lg:grid-cols-2">
                <WorkspacesTile billing={billing} facts={facts} clients={clients} actions={actions} held={held} onOpenSeats={openSeats} />
                <CardTile billing={billing} facts={facts} busy={actions.pending === 'portal'} onPortal={() => openPortal('card_tile')} />
            </div>
            <CurrencyRow billing={billing} block={block} onCurrency={onCurrency} />
            {calendar && (
                <p className="flex items-start gap-2 px-1 text-xs text-pretty text-muted-foreground">
                    <CalendarIcon className="mt-px size-3.5 shrink-0" />
                    <span>
                        <span className="font-medium text-foreground">{calendar.when}</span> · {calendar.hint}
                    </span>
                </p>
            )}
            {!facts.over && facts.monthlyDetail && <p className="px-1 text-xs text-muted-foreground">{facts.monthlyDetail}</p>}
            <PaymentHistory version={[status, seats, billing.monthlyCents, billing.currency].join(':')} upcoming={upcomingOf(billing, facts)} load={loadPayments} onPortal={() => openPortal('history')} />
            {sold.autoTopUp && (
                <SeatsDialog
                    open={changing}
                    onOpenChange={setChanging}
                    startsOn={tab}
                    automatic={facts.trial ? undefined : { saved: sold.autoTopUp, onSave: onAutoTopUp }}
                    topUpThreshold={sold.autoTopUp.enabled ? sold.autoTopUp.threshold : undefined}
                    seats={sold.seats}
                    floor={sold.activeWorkspaces}
                    tiers={sold.priceTiers}
                    addOnsCents={sold.proAppsCents + sold.machinesCents}
                    endsTrial={facts.trial}
                    onQuote={onQuote}
                    onChange={onChangeSeats}
                />
            )}
        </div>
    )
}

// The invoices already out keep the currency they were in: the date of the first one in the new currency
// shows until it comes. A plan that ended starts again in either, unless Rerun's team holds it.
function CurrencyRow({ billing, block, onCurrency }: { billing: StripeBilling; block: WriteBlock | null; onCurrency: PlanProps['onCurrency'] }) {
    const t = useTranslations('billing.tiles.payment')
    const locale = useLocale()
    const currency = useInvoiceCurrency(billing, onCurrency)
    const blockReason = useBlockReason(billing.status === 'ended' ? (billing.heldByRerun ? 'suspended' : null) : block)
    const reason = blockReason ?? currency.locked
    return (
        <PanelList>
            <PanelRow
                icon={CoinsIcon}
                title={t('currency')}
                description={currency.startsAt ? t('currencyFrom', { currency: currency.value, date: longDate(currency.startsAt, locale) }) : undefined}
                actions={
                    <TooltipDisabledReason reason={reason}>
                        <CurrencyPicker value={currency.value} onChange={currency.onChange} disabled={!!reason || currency.changing} />
                    </TooltipDisabledReason>
                }
            />
        </PanelList>
    )
}

function CardTile({ billing: { card }, facts, busy, onPortal }: { billing: StripeBilling; facts: BillingFacts; busy: boolean; onPortal: () => void }) {
    const t = useTranslations('organization.billing')
    return (
        <Tile
            icon={CreditCardIcon}
            title={t('tiles.card')}
            actions={
                <Button variant="outline" size="sm" loading={busy} onClick={onPortal} className="flex-1">
                    {t('portal')}
                    <ExternalLinkIcon />
                </Button>
            }
        >
            <div className="flex min-w-0 items-center gap-3">
                <CardBrand card={card} />
                <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{facts.cardLabel ?? t('noCard')}</p>
                    {card && <p className="truncate text-xs text-muted-foreground tabular-nums">{card.kind === 'link' ? card.email : t('tiles.expires', { date: cardExpiry(card) })}</p>}
                </div>
            </div>
            <p className="text-xs text-pretty text-muted-foreground">{t('portalHint')}</p>
        </Tile>
    )
}
