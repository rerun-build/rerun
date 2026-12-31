'use client'

import { formatAmount, type Currency } from '@rerun/contracts'
import { CurrencyPicker } from '@rerun/ui/forms'
import { MOTION } from '@rerun/ui/motion'
import { Badge } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { PanelList } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { InvoiceSummary, SubscriptionState } from '@/ee/services/billing'
import { appInfo } from '@/lib/apps/catalog'
import { DownloadIcon } from '@/lib/icons'

import { BusinessDetailsForm, TaxIdStatusBadge } from '../BusinessDetailsPane'
import { countryName } from '@/lib/country-name'
import { CardSetupForm } from '../CardSetup'
import { invoiceStatusLabel } from '../invoices'
import { SummaryRows } from '../parts'
import { billingDate, CardLine, Explain, Note, Panel } from './bits'
import type { PanelProps, TilesData } from './views'

// What the next invoices are in. `startsAt`: changed since the last one, so the note says from which on.
export type InvoiceCurrency = { value: Currency; startsAt: string | null; locked?: string; changing: boolean; onChange: (currency: Currency) => void }

export function PaymentPanel({ state, go, currency }: Pick<PanelProps, 'state' | 'go'> & { currency?: InvoiceCurrency }) {
    const t = useTranslations('billing.tiles.payment')
    const tBusiness = useTranslations('billing.business')
    const locale = useLocale()
    const { business } = state
    return (
        <Panel>
            <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">{t('card')}</p>
                <CardLine card={state.card} action={state.card ? t('replace') : t('add')} onAction={() => go('card')} />
                <p className="text-xs text-muted-foreground">{t('everyCharge')}</p>
            </div>
            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3">
                    <p className="text-sm font-medium">{t('onInvoices')}</p>
                    <TooltipDisabledReason reason={business.country ? undefined : tBusiness('noAddress')}>
                        <Button size="xs" variant="ghost" disabled={!business.country} onClick={() => go('business')}>
                            {t('edit')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
                <SummaryRows
                    rows={[
                        ...(currency ? [
                                  {
                                      label: t('currency'),
                                      value: (
                                          <TooltipDisabledReason reason={currency.locked}>
                                              <CurrencyPicker value={currency.value} onChange={currency.onChange} disabled={!!currency.locked || currency.changing} />
                                          </TooltipDisabledReason>
                                      ),
                                  },
                              ] : []),
                        { label: t('company'), value: business.name ?? '-', muted: !business.name },
                        { label: t('country'), value: business.country ? countryName(business.country, locale) : '-', muted: !business.country },
                        {
                            label: t('taxId'),
                            value: business.taxId ? (
                                <span className="inline-flex items-center gap-2">
                                    {business.taxId.value}
                                    <TaxIdStatusBadge status={business.taxId.status} />
                                </span>
                            ) : (
                                '-'
                            ),
                            muted: !business.taxId,
                        },
                    ]}
                />
                <AnimatePresence initial={false}>
                    {currency?.startsAt && (
                        <motion.div key="next-currency" {...MOTION.collapse} className="overflow-hidden">
                            <Note>{t('currencyFrom', { currency: currency.value, date: billingDate(currency.startsAt, locale) })}</Note>
                        </motion.div>
                    )}
                </AnimatePresence>
            </div>
        </Panel>
    )
}

// A new card, or the card that pays a declined invoice: saving it retries the invoice.
export function CardPanel({ state, onDone }: PanelProps) {
    const t = useTranslations('billing.tiles.payment')
    const locale = useLocale()
    const pastDue = state.status === 'past_due'
    const due = pastDue && state.openInvoice ? state.openInvoice : null
    return (
        <Panel>
            <CardSetupForm
                cta={due ? t('saveAndPay', { amount: formatAmount(due.amountCents, due.currency) }) : t('saveCard')}
                footnote={due ? undefined : t('cardFootnote')}
                onSaved={() => void onDone(pastDue ? { title: t('success.paidTitle'), body: t('success.paidBody') } : { title: t('success.cardTitle'), body: t('success.cardBody') })}
            >
                {due && <SummaryRows rows={[{ label: t('invoiceOf', { date: billingDate(due.createdAt, locale) }), value: formatAmount(due.amountCents, due.currency), strong: true }]} />}
            </CardSetupForm>
        </Panel>
    )
}

export function BusinessPanel({ state, onDone }: { state: Pick<SubscriptionState, 'business'>; onDone: PanelProps['onDone'] }) {
    const t = useTranslations('billing.tiles.payment')
    return (
        <Panel>
            <BusinessDetailsForm
                business={state.business}
                onSaved={async () => undefined}
                onDone={outcome => void onDone(outcome === 'saved' ? { title: t('success.detailsTitle'), body: t('success.detailsBody') } : { title: t('success.numberRemovedTitle'), body: t('success.detailsBody') })}
            />
        </Panel>
    )
}

type TilesT = ReturnType<typeof useTranslations<'billing.tiles'>>
type MachineSizeT = ReturnType<typeof useTranslations<'billing.machine.sizes'>>

// "Pro + LinkedIn Pro", "2 credit packs", "LinkedIn Pro (prorated)": what an invoice charged for.
function invoiceLabel(invoice: Pick<InvoiceSummary, 'items' | 'prorated'>, t: TilesT, tSize: MachineSizeT): string {
    const names = invoice.items.map(item => {
        if (item.kind === 'plan') return t('invoice.plan')
        if (item.kind === 'machine') return t('invoice.machine', { size: tSize(item.size) })
        if (item.kind === 'storage') return t('invoice.storage', { count: item.quantity })
        if (item.kind === 'credit_pack') return t('invoice.creditPacks', { count: item.quantity })
        return t('invoice.appSlots', { app: appInfo(item.app).name, count: item.quantity })
    })
    if (!names.length) return t('invoice.other')
    const joined = names.join(' + ')
    return invoice.prorated ? t('invoice.prorated', { items: joined }) : joined
}

function InvoiceBadge({ status }: { status: string }) {
    const t = useTranslations('billing.tiles.invoice')
    const tStatus = useTranslations('billing.plan.invoices')
    if (status === 'paid')
        return (
            <Badge size="sm" tone="green">
                {t('paid')}
            </Badge>
        )
    if (status === 'open')
        return (
            <Badge size="sm" tone="red">
                {t('unpaid')}
            </Badge>
        )
    return (
        <Badge size="sm" tone="neutral">
            {invoiceStatusLabel(status, tStatus)}
        </Badge>
    )
}

export function InvoiceRows({ invoices, limit, download }: { invoices: InvoiceSummary[] | null; limit?: number; download?: boolean }) {
    const t = useTranslations('billing.tiles')
    const tSize = useTranslations('billing.machine.sizes')
    const locale = useLocale()
    if (!invoices) {
        return (
            <PanelList>
                {Array.from({ length: limit ?? 4 }, (_, index) => (
                    <PanelRow key={index}>
                        <span className="flex items-center gap-3">
                            <Skeleton className="h-4 w-12" />
                            <Skeleton className="h-4 flex-1" />
                            <Skeleton className="h-4 w-14" />
                        </span>
                    </PanelRow>
                ))}
            </PanelList>
        )
    }
    const shown = limit ? invoices.slice(0, limit) : invoices
    return (
        <PanelList>
            {shown.map(invoice => {
                const href = invoice.pdfUrl ?? invoice.hostedUrl ?? undefined
                return (
                    <PanelRow
                        key={invoice.id}
                        actions={
                            download &&
                            href && (
                                <Button asChild size="icon-sm" variant="ghost" aria-label={t('invoice.download')}>
                                    <a href={href} target="_blank" rel="noreferrer">
                                        <DownloadIcon />
                                    </a>
                                </Button>
                            )
                        }
                    >
                        <span className="flex items-center gap-3 text-sm">
                            <span className="min-w-14 shrink-0 whitespace-nowrap text-muted-foreground">{billingDate(invoice.createdAt, locale)}</span>
                            <span className="min-w-0 flex-1 truncate">{invoiceLabel(invoice, t, tSize)}</span>
                            <span className="tabular-nums">{formatAmount(invoice.amountCents, invoice.currency)}</span>
                            <InvoiceBadge status={invoice.status} />
                        </span>
                    </PanelRow>
                )
            })}
        </PanelList>
    )
}

export function InvoicesPanel({ state, data }: { state: Pick<SubscriptionState, 'status'>; data: Pick<TilesData, 'invoices'> }) {
    const t = useTranslations('billing.tiles.invoices')
    if (data.invoices && data.invoices.length === 0) return <Explain>{state.status === 'trialing' ? t('emptyTrial') : t('empty')}</Explain>
    return (
        <Panel>
            <InvoiceRows invoices={data.invoices} download />
        </Panel>
    )
}

