import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DAY_MS, formatAmount, TRIAL_DAYS, whiteLabelMonthlyCents, type Currency } from '@rerun/contracts'
import { longDate } from '@rerun/i18n/format'
import type { Locale } from '@rerun/i18n'

import { sendOrganizationBillingEmail } from '@/app/api/_services/email.service'
import type { Database } from '@/app/api/database.types'
import { stripe } from '@/ee/lib/billing/stripe'
import { deletionDayOf, retentionDaysOf, seatsOfSubscription } from '@/ee/lib/billing/white-label'
import { CONSOLE_HOME, consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { loadEmailRecipient } from '@/lib/email/recipient'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { APP_URL } from '@/lib/app-url'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'

// What Rerun tells the owners of an organization about what it pays: in Rerun's name, on Rerun's
// address, since its clients never see any of it.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

const CONSOLE_URL = `${APP_URL}${CONSOLE_HOME}`
const BILLING_URL = `${CONSOLE_URL}/billing`

type Owner = { email: string; locale: Locale }

async function ownersOf(supabase: Client, organizationId: string): Promise<Owner[]> {
    const { data, error } = await selectAll(supabase, 'organization_members', ['user_id'] as const, { organization_id: organizationId, role: 'owner' })
    if (error) throw new Error(error.message)
    const owners = await Promise.all(
        data.map(async ({ user_id }) => {
            const recipient = await loadEmailRecipient(supabase, user_id)
            return recipient ? { email: recipient.email, locale: await recipientLocale(supabase, user_id, null) } : null
        }),
    )
    return owners.filter(owner => owner !== null)
}

async function organizationOf(supabase: Client, organizationId: string) {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['name', 'max_workspaces', 'ended_at', 'deletion_notice_at', 'trial_ends_at', 'trial_converted_at'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    return data
}

// False when it has owners and none was written to: that notice is tried again. With no owner left to
// tell, there is nothing to try again.
export async function tellOwners(supabase: Client, organizationId: string, write: (owner: Owner) => Promise<{ ok: boolean }>): Promise<boolean> {
    const owners = await ownersOf(supabase, organizationId)
    if (owners.length === 0) return true
    const results = await Promise.allSettled(owners.map(write))
    return results.some(result => result.status === 'fulfilled' && result.value.ok)
}

// Its console just opened, without a card: what is left before its first client.
export async function welcomeOrganization(supabase: Client, organizationId: string, locale?: Locale): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    return tellOwners(supabase, organizationId, owner =>
        sendOrganizationBillingEmail({ to: owner.email, kind: 'welcome', organizationName: organization.name, trialDays: TRIAL_DAYS, actionUrl: CONSOLE_URL, locale: locale ?? owner.locale }),
    )
}

// The apps pack is paid: its owners get the guide of the setup, or the console's Apps tab where there is none.
export async function noticeAppsPackStarted(supabase: Client, organizationId: string, guideUrl: string | null): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    return tellOwners(supabase, organizationId, owner =>
        sendOrganizationBillingEmail({ to: owner.email, kind: 'appsPack', organizationName: organization.name, actionUrl: guideUrl ?? `${CONSOLE_URL}/apps`, locale: owner.locale }),
    )
}

// What the end of the trial bills: the workspaces it chose, every month from that day.
type TrialTerms = { workspaces: number; trialEndsAt: string }

type StartedClient = { name: string; workspaceId: number }

// What the card is charged every month from the end of the trial, before tax.
type TrialCharge = { cents: number; currency: string }

// The receipt of a trial the card networks ask for: how long it lasts, when the card is first charged,
// how much, and how to cancel before. It just opened, with no add-on yet: the workspaces are the bill.
// `client`: the one whose activation started it, null when it could not be made.
export async function noticeOrganizationTrialStarted(supabase: Client, organizationId: string, terms: TrialTerms & { currency: Currency }, client: StartedClient | null, locale?: Locale): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    const charge = { cents: whiteLabelMonthlyCents(terms.workspaces, terms.currency), currency: terms.currency }
    return tellOwners(supabase, organizationId, owner => {
        const language = locale ?? owner.locale
        return sendOrganizationBillingEmail({ to: owner.email, kind: 'trialStarted', organizationName: organization.name, ...trialLabels(terms, charge, language), trialDays: TRIAL_DAYS, clientName: client?.name, actionUrl: client ? `${APP_URL}${consoleWorkspacePath(client.workspaceId)}` : BILLING_URL, locale: language })
    })
}

function trialLabels({ workspaces, trialEndsAt }: TrialTerms, charge: TrialCharge, locale: Locale) {
    return { workspaces, amountLabel: formatAmount(charge.cents, charge.currency, locale), trialEndLabel: longDate(trialEndsAt, locale) }
}

// The first invoice as Stripe will draw it at the end of the trial: the workspaces and the Pro apps
// account the trial gave, before tax.
async function firstInvoiceCharge(subscriptionId: string): Promise<TrialCharge> {
    const preview = await stripe.invoices.createPreview({ subscription: subscriptionId })
    return { cents: preview.total_excluding_tax ?? preview.subtotal, currency: preview.currency }
}

export type TrialReminders = { reminded: string[]; failed: string[] }

// The day before a trial ends, its owners are told what is charged and when, once: the organization is
// taken before anyone is written to, and given back when nobody got it. A trial cancelled meanwhile
// charges nothing, so it is not told.
export async function remindEndingOrganizationTrials(supabase: Client, now: Date = new Date()): Promise<TrialReminders> {
    const { data, error } = await selectAll(supabase, 'organizations', ['id', 'stripe_subscription_id', 'trial_ends_at'] as const, {
        billing: 'stripe',
        subscription_status: 'trialing',
        cancel_at: { isNull: true },
        trial_reminder_sent_at: { isNull: true },
        trial_ends_at: { gt: now.toISOString(), lte: new Date(now.getTime() + DAY_MS).toISOString() },
    })
    if (error) throw new Error(error.message)
    const outcome: TrialReminders = { reminded: [], failed: [] }
    for (const organization of data) {
        try {
            if (await remindTrialEnd(supabase, organization, now)) outcome.reminded.push(organization.id)
        } catch (err) {
            console.error('[organizations] the reminder of an ending trial failed, the next sweep tries again', organization.id, err)
            outcome.failed.push(organization.id)
        }
    }
    return outcome
}

// Everything is read before the organization is taken, and it is given back whatever stops the
// sending, so a failure is tried again by the next sweep.
async function remindTrialEnd(supabase: Client, organization: { id: string; stripe_subscription_id: string | null; trial_ends_at: string | null }, now: Date): Promise<boolean> {
    const { stripe_subscription_id: subscriptionId, trial_ends_at: trialEndsAt } = organization
    if (!subscriptionId || !trialEndsAt) return false
    const [subscription, charge, named] = await Promise.all([stripe.subscriptions.retrieve(subscriptionId), firstInvoiceCharge(subscriptionId), organizationOf(supabase, organization.id)])
    if (!named) return false
    const terms = { workspaces: seatsOfSubscription(subscription), trialEndsAt }

    const { data: claimed, error } = await supabase.from('organizations').update<OrganizationUpdate>({ trial_reminder_sent_at: now.toISOString() }).eq('id', organization.id).is('trial_reminder_sent_at', null).select('id')
    if (error) throw new Error(error.message)
    if (!claimed?.length) return false
    let reached = false
    try {
        reached = await tellOwners(supabase, organization.id, owner =>
            sendOrganizationBillingEmail({ to: owner.email, kind: 'trialEnding', organizationName: named.name, ...trialLabels(terms, charge, owner.locale), actionUrl: BILLING_URL, locale: owner.locale }),
        )
    } finally {
        if (!reached) {
            const { error: releaseError } = await supabase.from('organizations').update<OrganizationUpdate>({ trial_reminder_sent_at: null }).eq('id', organization.id)
            if (releaseError) console.error('[organizations] the reminder of an ending trial could not be given back', organization.id, releaseError)
        }
    }
    return reached
}

// `first`: the payment that ends the trial, whose clients are stopped until it is paid. A later one leaves
// them running while Stripe tries again.
export async function noticeOrganizationPaymentFailed(supabase: Client, organizationId: string, invoice: { first: boolean; amountDueCents: number; currency: string; hostedUrl: string | null }): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    const amountLabel = invoice.amountDueCents > 0 ? formatAmount(invoice.amountDueCents, invoice.currency) : undefined
    return tellOwners(supabase, organizationId, owner => sendOrganizationBillingEmail({ to: owner.email, kind: invoice.first ? 'firstPaymentFailed' : 'paymentFailed', organizationName: organization.name, amountLabel, actionUrl: invoice.hostedUrl ?? BILLING_URL, locale: owner.locale }))
}

// What the auto top-up just did, or could not do: the only charges made while nobody was looking.
export async function noticeAutoTopUpBought(supabase: Client, organizationId: string, purchase: { seats: number; added: number; chargedCents: number; monthlyCents: number | null; currency: Currency }): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    return tellOwners(supabase, organizationId, owner => {
        const money = (cents: number) => formatAmount(cents, purchase.currency, owner.locale)
        return sendOrganizationBillingEmail({
            to: owner.email,
            kind: 'topUpBought',
            organizationName: organization.name,
            workspaces: purchase.seats,
            addedWorkspaces: purchase.added,
            amountLabel: money(purchase.chargedCents),
            ...(purchase.monthlyCents === null ? {} : { monthlyLabel: money(purchase.monthlyCents) }),
            actionUrl: BILLING_URL,
            locale: owner.locale,
        })
    })
}

export async function noticeAutoTopUpRefused(supabase: Client, organizationId: string): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    return tellOwners(supabase, organizationId, owner => sendOrganizationBillingEmail({ to: owner.email, kind: 'topUpRefused', organizationName: organization.name, actionUrl: BILLING_URL, locale: owner.locale }))
}

export async function noticeAutoTopUpLimit(supabase: Client, organizationId: string, max: number): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization) return false
    return tellOwners(supabase, organizationId, owner => sendOrganizationBillingEmail({ to: owner.email, kind: 'topUpLimit', organizationName: organization.name, workspaces: max, actionUrl: BILLING_URL, locale: owner.locale }))
}

async function noticeDeletion(supabase: Client, organizationId: string, kind: 'suspended' | 'deletion'): Promise<boolean> {
    const organization = await organizationOf(supabase, organizationId)
    if (!organization?.ended_at) return false
    const deletionDay = deletionDayOf(organization.ended_at, organization.deletion_notice_at, retentionDaysOf(organization))
    return tellOwners(supabase, organizationId, owner => sendOrganizationBillingEmail({ to: owner.email, kind, organizationName: organization.name, deletionLabel: longDate(deletionDay, owner.locale), actionUrl: BILLING_URL, locale: owner.locale }))
}

export function noticeOrganizationSuspended(supabase: Client, organizationId: string): Promise<boolean> {
    return noticeDeletion(supabase, organizationId, 'suspended')
}

export function noticeOrganizationDeletion(supabase: Client, organizationId: string): Promise<boolean> {
    return noticeDeletion(supabase, organizationId, 'deletion')
}
