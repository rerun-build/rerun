'use client'

import { brandPalette, type Brand } from '@rerun/contracts'
import { Appear, staggerDelay } from '@rerun/ui/motion'
import { cardBandColors } from '@rerun/ui/shader-band'
import { useTranslations } from 'next-intl'
import { useMemo, type ReactNode } from 'react'

import { BrandLogo } from '@/components/brand/BrandLogo'
import { BrandProvider } from '@/components/brand/BrandProvider'
import { DeepBand } from '@/components/ui/shader-band'
import { Building2, CalendarIcon, PlusIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { BillingFacts, StripeBilling } from './useBillingFacts'

const PILL = { quiet: 'bg-white/15 ring-1 ring-white/25', warning: 'light bg-white text-warning', danger: 'light bg-white text-destructive' } as const

const PILL_OF: Record<StripeBilling['status'], keyof typeof PILL> = { notStarted: 'quiet', trialing: 'quiet', active: 'quiet', canceling: 'warning', past_due: 'danger', paymentDue: 'danger', ended: 'danger' }

type PlanBandProps = { brand: Brand; billing: StripeBilling; facts: BillingFacts; action?: ReactNode; children: ReactNode }

// The plan on the agency's own colour, in the shade of it white words read on, and what comes next as a white sheet
// laid on it.
export function PlanBand({ brand, billing, facts, action, children }: PlanBandProps) {
    const t = useTranslations('organization.billing')
    const { status } = billing
    const colors = useMemo(() => cardBandColors(brandPalette(brand.color).light.brandText), [brand.color])
    const line = () => {
        if (status === 'notStarted') return t('band.notStarted')
        if (status === 'paymentDue') return t('band.paymentDue')
        if (status === 'ended') return t('band.ended')
        if (status === 'trialing') return facts.monthly ? t('band.trial', { date: facts.date(billing.trialEndsAt), amount: facts.monthly }) : t('band.trialUntil', { date: facts.date(billing.trialEndsAt) })
        return facts.monthly && t('monthly', { amount: facts.monthly })
    }
    return (
        <BrandProvider brand={brand}>
            <DeepBand colors={colors} className="shadow-[0_10px_24px_-18px_var(--deep-band-glow)]">
                <div className="relative flex flex-wrap items-center gap-x-5 gap-y-4 p-5 @lg:p-6">
                    <BrandLogo size="lg" />
                    <div className="min-w-0 flex-1 basis-56">
                        <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-2xl leading-tight font-bold tracking-tight">{t('band.name')}</h2>
                            <span className={cn('shrink-0 rounded-full px-2 py-0.5 text-xs font-medium', PILL[PILL_OF[status]])}>{facts.daysLeft === null ? t(`status.${status}`) : t('daysLeft', { days: facts.daysLeft })}</span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-pretty">{line()}</p>
                    </div>
                    {action}
                </div>
                <div className="relative mx-2 mb-2 rounded-xl bg-background px-4 pt-3 text-foreground shadow-sm @lg:mx-3 @lg:mb-3">{children}</div>
            </DeepBand>
        </BrandProvider>
    )
}

export function InvoiceSheet({ billing, facts }: { billing: StripeBilling; facts: BillingFacts }) {
    const t = useTranslations('organization.billing')
    const { status } = billing
    if (status === 'canceling' || status === 'ended')
        return (
            <>
                <p className="text-sm font-medium">{t('sheet.none')}</p>
                <p className="pb-3 text-xs text-pretty text-muted-foreground">{facts.calendar?.when}</p>
            </>
        )
    const { cardLabel } = facts
    const charge = () => {
        if (status === 'paymentDue') return t('sheet.refused')
        if (status === 'past_due') return cardLabel ? t('sheet.retried', { card: cardLabel }) : t('sheet.retriedNoCard')
        if (!facts.nextChargeAt) return null
        const date = facts.date(facts.nextChargeAt)
        return cardLabel ? t('sheet.chargedTo', { date, card: cardLabel }) : t('sheet.charged', { date })
    }
    return (
        <>
            <p className="text-sm font-medium">{t(facts.trial || status === 'paymentDue' ? 'sheet.first' : 'sheet.next')}</p>
            <p className="text-xs text-pretty text-muted-foreground">{charge()}</p>
            <div className="mt-2 border-t border-border/70">
                <InvoiceLines billing={billing} facts={facts} />
            </div>
        </>
    )
}

type Line = { key: string; icon: typeof PlusIcon; label: string; detail?: string; amount?: string }

function InvoiceLines({ billing: { billedSeats, scheduledSeats, proAppsCents, machinesCents }, facts: { nextInvoice, money } }: { billing: StripeBilling; facts: BillingFacts }) {
    const t = useTranslations('organization.billing.sheet')
    const tHistory = useTranslations('organization.billing.history')
    const changesCents = nextInvoice?.changesCents ?? 0
    const lines: Line[] = [
        {
            key: 'workspaces',
            icon: Building2,
            label: t('workspaces', { count: nextInvoice?.seats ?? scheduledSeats?.seats ?? billedSeats }),
            detail: nextInvoice ? t('each', { amount: money(nextInvoice.eachCents) }) : undefined,
            amount: nextInvoice ? money(nextInvoice.workspacesCents) : undefined,
        },
        ...(proAppsCents > 0 ? [{ key: 'apps', icon: PlusIcon, label: t('proApps'), amount: money(proAppsCents) }] : []),
        ...(machinesCents > 0 ? [{ key: 'machines', icon: PlusIcon, label: t('machines'), amount: money(machinesCents) }] : []),
        ...(changesCents !== 0 ? [{ key: 'changes', icon: CalendarIcon, label: tHistory('planChange'), detail: tHistory('planChangeDetail'), amount: money(changesCents) }] : []),
    ]
    return (
        <>
            <ul className="flex flex-col py-1">
                {lines.map(({ key, icon: LineIcon, label, detail, amount }, index) => (
                    <li key={key}>
                        <Appear preset="fade" delay={staggerDelay(index)} className="flex items-center gap-3 py-2 text-sm">
                            <span className="flex size-6 shrink-0 items-center justify-center">
                                <LineIcon className="size-4 text-muted-foreground" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block truncate">{label}</span>
                                {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
                            </span>
                            {amount && <span className="tabular-nums">{amount}</span>}
                        </Appear>
                    </li>
                ))}
            </ul>
            {nextInvoice && (
                <div className="flex items-baseline justify-between gap-3 border-t border-border/70 py-3">
                    <span className="text-sm font-medium">{changesCents !== 0 ? tHistory('next') : t('total')}</span>
                    <span className="text-lg font-semibold tabular-nums">{money(nextInvoice.totalCents)}</span>
                </div>
            )}
            <p className={nextInvoice ? '-mt-1.5 pb-3 text-xs text-muted-foreground' : 'pb-3 text-xs text-muted-foreground'}>{t('taxes')}</p>
        </>
    )
}
