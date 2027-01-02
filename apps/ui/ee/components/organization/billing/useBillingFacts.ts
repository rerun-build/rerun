import { DAY_MS, tieredWorkspaceCents, WHITE_LABEL_MIN_WORKSPACES, whiteLabelMonthlyCents } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import { useClientValue } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'

import { cardBrandName, LINK_NAME } from '@/ee/lib/billing/card-brand'
import { clampWorkspaces } from '@/ee/lib/organizations/agency-offer'
import type { OrganizationBilling } from '@/ee/services/organization-billing.service'

import { useMoney } from '../useMoney'

export type StripeBilling = Extract<OrganizationBilling, { mode: 'stripe' }>

// The invoice to come, on the count it will be charged for. Null when Stripe did not tell the price: no
// amount beats a wrong one.
// `changesCents`: what the month changed, settled with it.
type NextInvoice = { seats: number; eachCents: number; workspacesCents: number; changesCents: number; totalCents: number }

function nextInvoiceOf({ priceTiers, workspaceCents, monthlyCents, pendingCents, billedSeats, scheduledSeats, proAppsCents, machinesCents }: StripeBilling): NextInvoice | null {
    if (monthlyCents === null || workspaceCents === null || pendingCents === null) return null
    if (!scheduledSeats) return { seats: billedSeats, eachCents: workspaceCents, workspacesCents: monthlyCents - proAppsCents - machinesCents, changesCents: pendingCents, totalCents: Math.max(monthlyCents + pendingCents, 0) }
    if (!priceTiers) return null
    const eachCents = tieredWorkspaceCents(priceTiers, scheduledSeats.seats)
    const workspacesCents = Math.max(scheduledSeats.seats, WHITE_LABEL_MIN_WORKSPACES) * eachCents
    return { seats: scheduledSeats.seats, eachCents, workspacesCents, changesCents: 0, totalCents: workspacesCents + proAppsCents + machinesCents }
}

// Nights left, as a person counts them: a trial that ends tomorrow morning has one day left.
function daysUntil(end: Date): number {
    const today = new Date()
    return Math.max(0, Math.round((new Date(end).setHours(0, 0, 0, 0) - today.setHours(0, 0, 0, 0)) / DAY_MS))
}

// What every part of the page says of the plan, worded once.
export function useBillingFacts(billing: StripeBilling) {
    const t = useTranslations('organization.billing')
    const locale = useLocale()
    const money = useMoney()
    const date = (iso: string | null) => (iso ? longDate(iso, locale) : '')
    const { status, prorated, seats, activeWorkspaces, proAppsCents, machinesCents, monthlyCents, workspaceCents, periodEnd, trialEndsAt, cancelAt, deletionAt, card } = billing
    const daysLeft = useClientValue(() => (trialEndsAt ? daysUntil(new Date(trialEndsAt)) : null), null)
    const renewSeats = prorated ? clampWorkspaces(activeWorkspaces) : Math.max(seats, activeWorkspaces, WHITE_LABEL_MIN_WORKSPACES)
    const renewAmount = money(whiteLabelMonthlyCents(renewSeats, billing.currency) + proAppsCents + machinesCents)

    const monthlyDetail = () => {
        if (workspaceCents === null) return null
        const parts = { workspace: money(workspaceCents), apps: money(proAppsCents), machines: money(machinesCents) }
        if (proAppsCents > 0 && machinesCents > 0) return t('perWorkspaceAppsAndMachines', parts)
        if (proAppsCents > 0) return t('perWorkspaceAndApps', parts)
        if (machinesCents > 0) return t('perWorkspaceAndMachines', parts)
        return t('perWorkspace', { amount: parts.workspace })
    }

    // The day that matters and what it means, for a plan that runs or stops on its own.
    const calendar = {
        trialing: { when: t('trialEnds', { date: date(trialEndsAt) }), hint: t('trialHint') },
        active: { when: t('renews', { date: date(periodEnd) }), hint: t('cancelHint') },
        canceling: { when: t('endsOn', { date: date(cancelAt) }), hint: t(trialEndsAt ? 'cancelingTrialHint' : 'cancelingHint') },
        ended: { when: t('deletedOn', { date: date(deletionAt) }), hint: t('endedHint') },
    }

    return {
        trial: status === 'trialing',
        // Nothing runs, and nothing is charged by itself any more.
        over: status === 'ended',
        daysLeft,
        renewSeats,
        renewAmount,
        monthly: monthlyCents === null ? null : money(monthlyCents),
        monthlyDetail: monthlyDetail(),
        calendar: status in calendar ? calendar[status as keyof typeof calendar] : null,
        cardLabel: card && (card.kind === 'link' ? LINK_NAME : t('card', { cardBrand: cardBrandName(card.brand), last4: card.last4 })),
        nextChargeAt: status === 'trialing' ? trialEndsAt : periodEnd,
        nextInvoice: nextInvoiceOf(billing),
        date,
        money,
    }
}

export type BillingFacts = ReturnType<typeof useBillingFacts>
