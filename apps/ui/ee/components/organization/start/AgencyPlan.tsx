'use client'

import NumberFlow from '@number-flow/react'
import { AMOUNT_LOCALE, creditPriceCents, ORGANIZATION_CREDIT_MIN_USD, TRIAL_DAYS, trialEndDate, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_TRIAL_WORKSPACES, whiteLabelMonthlyCents, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { useCurrency } from '@rerun/ui/forms'
import { Badge } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { CountFlow, UsdFlow } from '@/ee/components/dialogs/billing/parts'
import { usePriceText } from '@/hooks/usePriceText'
import { CheckIcon } from '@/lib/icons'

const INCLUDED = ['brand', 'clients', 'team', 'credit'] as const

type AgencyPlanProps = { workspaces: number; brand: { name: string; address: string }; trial: boolean }

// What the count costs, every workspace at the price the total reaches, under an agency's own brand. With
// the trial, nothing today and the total from the day it ends.
export function AgencyPlan({ workspaces, brand, trial }: AgencyPlanProps) {
    const t = useTranslations('organization.start.summary')
    const locale = useLocale()
    const { currency } = useCurrency()
    const money = usePriceText()
    const baseCents = whiteLabelWorkspaceCents(WHITE_LABEL_MIN_WORKSPACES, currency)
    const workspaceCents = whiteLabelWorkspaceCents(workspaces, currency)
    const totalCents = whiteLabelMonthlyCents(workspaces, currency)
    const savedCents = Math.max(workspaces, WHITE_LABEL_MIN_WORKSPACES) * (baseCents - workspaceCents)
    const saving = 1 - workspaceCents / baseCents
    return (
        <section aria-label={t('title')} className="w-full max-w-md overflow-hidden rounded-2xl bg-card ring-1 ring-border lg:shadow-2xl">
            <div className="flex items-center gap-3 border-b border-border p-5 sm:px-6">
                <span aria-hidden className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand text-base font-semibold text-brand-ink">
                    {brand.name.charAt(0).toUpperCase()}
                </span>
                <div className="min-w-0">
                    <p className="truncate font-medium">{brand.name}</p>
                    <p className="truncate text-xs text-muted-foreground">{brand.address}</p>
                </div>
            </div>
            <div className="space-y-5 p-5 sm:p-6">
                <div className="space-y-2">
                    <div className="flex items-center justify-between gap-3">
                        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{t('perWorkspace')}</p>
                        {saving > 0 && (
                            <Badge size="sm" tone="green">
                                {t.rich('save', { percent: () => <NumberFlow value={saving} format={{ style: 'percent', maximumFractionDigits: 0 }} locales={AMOUNT_LOCALE} /> })}
                            </Badge>
                        )}
                    </div>
                    <p className="flex items-baseline gap-1.5">
                        <span className="text-5xl font-medium tracking-tight tabular-nums">
                            <UsdFlow cents={workspaceCents} />
                        </span>
                        <span className="text-sm text-muted-foreground">{t('perMonth')}</span>
                    </p>
                    {savedCents > 0 && <p className="text-sm text-brand-text">{t.rich('saved', { amount: () => <UsdFlow cents={savedCents} /> })}</p>}
                </div>
                <dl className="space-y-2 border-t border-border pt-4 text-sm">
                    <div className="flex items-center justify-between gap-3">
                        <dt className="text-muted-foreground">{t.rich('line', { count: workspaces, n: () => <CountFlow value={workspaces} />, price: () => <UsdFlow cents={workspaceCents} /> })}</dt>
                        <dd className="font-medium tabular-nums">
                            <UsdFlow cents={totalCents} />
                        </dd>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <dt className="font-medium">{t('total')}</dt>
                        <dd className="text-xl font-medium tabular-nums">
                            <UsdFlow cents={totalCents} />
                        </dd>
                    </div>
                    {trial && (
                        <div className="flex items-center justify-between gap-3">
                            <dt className="font-medium">{t('dueToday')}</dt>
                            <dd className="text-xl font-medium tabular-nums">
                                <UsdFlow cents={0} />
                            </dd>
                        </div>
                    )}
                </dl>
                <ul className="space-y-2.5 border-t border-border pt-4">
                    {INCLUDED.map(id => (
                        <li key={id} className="flex items-start gap-3 text-sm">
                            <CheckIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-brand-text" />
                            <span>{t(`included.${id}`, { price: money(creditPriceCents(ORGANIZATION_CREDIT_MIN_USD, currency)) })}</span>
                        </li>
                    ))}
                </ul>
                <p className="text-xs text-muted-foreground text-pretty">
                    {trial ? t('trialTerms', { days: TRIAL_DAYS, count: WHITE_LABEL_TRIAL_WORKSPACES, date: longDate(trialEndDate(), locale) }) : t('terms')}
                </p>
            </div>
        </section>
    )
}
