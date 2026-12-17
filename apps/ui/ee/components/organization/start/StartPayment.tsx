'use client'

import { trialEndDate, whiteLabelMonthlyCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { UsdFlow } from '@/ee/components/dialogs/billing/parts'

// The card, the address and the tax ID, drawn by Stripe inside the page: the slot holds them.
export function PaymentSection({ payment }: { payment: ReactNode }) {
    const t = useTranslations('organization.start')
    return (
        <section aria-label={t('payment')} className="space-y-3">
            {payment}
        </section>
    )
}

// What Stripe charges, tax included once the address is known. `nextCents`: the first invoice after the
// trial; `trialEnd`: the day it is due.
export type StripeCharge = { todayCents: number; nextCents: number | null; trialEnd: Date | null }

// What the button commits to, in one line under it: the trial's end and the monthly amount after it.
// The list price stands in until Stripe's session has loaded.
export function ChargeLine({ workspaces, trial, charge }: { workspaces: number; trial: boolean; charge: StripeCharge | null }) {
    const t = useTranslations('organization.start')
    const locale = useLocale()
    const listCents = whiteLabelMonthlyCents(workspaces)
    const cents = trial ? (charge?.nextCents ?? listCents) : (charge?.todayCents ?? listCents)
    const amount = () => <UsdFlow cents={cents} />
    return (
        <p className="text-center text-xs text-muted-foreground text-pretty">
            {trial ? t.rich('chargeLine', { date: longDate(charge?.trialEnd ?? trialEndDate(), locale), amount }) : t.rich('chargeNow', { amount })}
        </p>
    )
}

// The step before, folded into one row once the agency is on the payment.
export function StepRecap({ name, address, workspaces, onEdit }: { name: string; address: string; workspaces: number; onEdit: () => void }) {
    const t = useTranslations('organization.start')
    return (
        <div className="flex items-center gap-3 rounded-xl p-3 ring-1 ring-border">
            <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand text-sm font-semibold text-brand-ink">
                {name.charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{name}</p>
                <p className="truncate text-xs text-muted-foreground">
                    {address} · {t('workspacesValue', { count: workspaces })}
                </p>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onEdit}>
                {t('edit')}
            </Button>
        </div>
    )
}
