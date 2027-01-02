import 'server-only'
import { WHITE_LABEL_SELF_SERVE_MAX, type OrganizationBillingView } from '@rerun/contracts'

import type { AutoTopUpChange, AutoTopUpRule } from '@/ee/lib/billing/auto-top-up'
import type { OrganizationBillingStatus } from '@/ee/lib/billing/white-label'
import { saveAutoTopUp } from '@/ee/services/organization-auto-top-up.service'
import { loadOrganizationBilling } from '@/ee/services/organization-billing.service'
import { countActiveWorkspaces, type OrganizationContext } from '@/ee/services/organization-context.service'
import { quoteSeats, setPaidSeats } from '@/ee/services/organization-seats.service'
import { AppError } from '@/lib/i18n/action-error'

// The billing operations of the organization API. Nobody is there to confirm a payment with the bank, and
// a trial ends only from the console: both are refused with their own reason.

type Charged = { chargedCents: number; billing: OrganizationBillingView }

// A first payment refused reads as any other unpaid one.
const API_STATUS: Record<OrganizationBillingStatus, OrganizationBillingView['status']> = { notStarted: 'not_started', trialing: 'trialing', active: 'active', paymentDue: 'past_due', past_due: 'past_due', canceling: 'canceling', ended: 'ended' }

export async function readBillingView(ctx: OrganizationContext): Promise<OrganizationBillingView> {
    const billing = await loadOrganizationBilling(ctx)
    if (billing.mode === 'manual') {
        return {
            status: 'manual',
            paidWorkspaces: ctx.organization.max_workspaces,
            activeWorkspaces: await countActiveWorkspaces(ctx.supabase, ctx.organization.id),
            scheduled: null,
            currency: null,
            workspaceCents: null,
            monthlyCents: null,
            periodEnd: null,
            trialEndsAt: null,
            autoTopUp: null,
            maxWorkspaces: WHITE_LABEL_SELF_SERVE_MAX,
        }
    }
    const { status, seats, activeWorkspaces, scheduledSeats, currency, workspaceCents, monthlyCents, periodEnd, trialEndsAt, autoTopUp } = billing
    return {
        status: API_STATUS[status],
        paidWorkspaces: seats,
        activeWorkspaces,
        scheduled: scheduledSeats && { workspaces: scheduledSeats.seats, startsAt: scheduledSeats.date },
        currency,
        workspaceCents,
        monthlyCents,
        periodEnd,
        trialEndsAt,
        autoTopUp,
        maxWorkspaces: WHITE_LABEL_SELF_SERVE_MAX,
    }
}

export async function quotePaidWorkspaces({ supabase, organization }: OrganizationContext, workspaces: number) {
    const { seats, currency, direction, dueNowCents, nextMonthlyCents, periodEnd } = await quoteSeats(supabase, organization.id, workspaces, { trial: 'refuse' })
    return { workspaces: seats, change: direction, currency, dueNowCents, monthlyCents: nextMonthlyCents, startsAt: direction === 'down' ? periodEnd : null }
}

export async function setPaidWorkspaces(ctx: OrganizationContext, workspaces: number): Promise<Charged> {
    const { chargedCents } = await setPaidSeats(ctx.supabase, ctx.organization.id, workspaces, 'offSession')
    return { chargedCents, billing: await readBillingView(ctx) }
}

export async function setAutoTopUp(ctx: OrganizationContext, change: Partial<AutoTopUpRule> & Pick<AutoTopUpChange, 'enabled'>): Promise<Charged> {
    const billing = await loadOrganizationBilling(ctx)
    if (billing.mode === 'manual' || !billing.autoTopUp) throw new AppError('organizationBillingManual')
    const { threshold, batch, max } = billing.autoTopUp
    const chargedCents = await saveAutoTopUp(ctx.supabase, ctx.organization.id, { threshold, batch, max, ...change })
    return { chargedCents, billing: await readBillingView(ctx) }
}
