import { deletionDayOf, isHeldByRerun, organizationBillingStatus, retentionDaysOf, type OrganizationBillingStatus } from '@/ee/lib/billing/white-label'

// What the console says on every page about what the organization pays: its free trial, a failed payment,
// a cancellation on its way, a subscription that ended and when everything is deleted. Nothing for a plan
// not started, which Getting started leads to, nor for an organization billed by hand, nor for one that pays
// and has nothing to fix, nor for one Rerun's team suspended: that one reads the console's own suspension
// notice, since paying would not lift it.
export type BillingNotice = { status: Exclude<OrganizationBillingStatus, 'active' | 'notStarted'>; date: string | null }

type Row = {
    status: string
    suspended_by: string | null
    billing: string
    stripe_subscription_id: string | null
    subscription_status: string | null
    cancel_at: string | null
    ended_at: string | null
    deletion_notice_at: string | null
    trial_ends_at: string | null
    trial_converted_at: string | null
}

export function billingNoticeOf(organization: Row): BillingNotice | null {
    if (organization.billing !== 'stripe' || isHeldByRerun(organization)) return null
    const status = organizationBillingStatus(organization)
    if (status === 'active' || status === 'notStarted') return null
    if (status === 'trialing') return { status, date: organization.trial_ends_at }
    if (status === 'canceling') return { status, date: organization.cancel_at }
    if (status === 'ended') return { status, date: organization.ended_at ? deletionDayOf(organization.ended_at, organization.deletion_notice_at, retentionDaysOf(organization)).toISOString() : null }
    return { status, date: null }
}
