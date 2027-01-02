import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { currencyOf, otherCurrency, reportBestEffortFailure, tieredMonthlyCents, tieredWorkspaceCents, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, whiteLabelStripeTiers, type Currency, type WhiteLabelStripeTier } from '@rerun/contracts'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { autoTopUpOf, type AutoTopUp } from '@/ee/lib/billing/auto-top-up'
import { WHITE_LABEL_TERMS_VERSION, whiteLabelSubscriptionConsent } from '@/ee/lib/billing/consent'
import { billedCurrency, requestCurrency, saleCurrency } from '@/ee/lib/billing/currency'
import { pendingCurrencyChange, replacedInAnotherCurrency, replacedSubscriptionId, withoutReplacedMark, type CurrencyLock, type PendingCurrencyChange } from '@/ee/lib/billing/currency-change'
import { standingColumns } from '@/ee/lib/billing/organization-seats'
import { idOf, stripe, subscriptionOfInvoice } from '@/ee/lib/billing/stripe'
import {
    deletionDayOf,
    ENDED_SUBSCRIPTION_STATUSES,
    isHeldByRerun,
    isOrganizationSubscription,
    isPlanNotStarted,
    isUnpaidTrial,
    organizationBillingStatus,
    organizationCheckoutMetadata,
    retentionDaysOf,
    seatItemOf,
    whiteLabelPriceId,
    type OrganizationBillingStatus,
} from '@/ee/lib/billing/white-label'
import { clampWorkspaces } from '@/ee/lib/organizations/agency-offer'
import { CONSOLE_HOME, START_DONE_PATH } from '@/ee/lib/organizations/console-routes'
import { CURRENCY_LOCK_EXPAND, currencyLock, replaceInCurrency, savedCard, type SavedCard } from '@/ee/services/billing'
import { reportWhiteLabelTrial } from '@/ee/services/billing-analytics.service'
import { machineCountsOf, machineItemsFor, machinesMonthlyCents } from '@/ee/services/organization-machines.service'
import { proAppItemsFor, proAppSlotsOf, proAppsMonthlyCents } from '@/ee/services/organization-pro-apps.service'
import { noticeOrganizationPaymentFailed, noticeOrganizationSuspended } from '@/ee/services/organization-billing-notices.service'
import { countActiveWorkspaces, type OrganizationContext } from '@/ee/services/organization-context.service'
import {
    abandonHeldRaise,
    assertSeats,
    keepPaidSeats,
    organizationOfSubscription,
    payFromConsole,
    pendingItemsOf,
    priceTiersOf,
    quoteSeats,
    readBillingRow,
    requireEditableSeats,
    setPaidSeats,
    withSeatsLock,
    writeSubscription,
    type BillingRow,
    type EditableSeats,
    type SeatsQuote,
} from '@/ee/services/organization-seats.service'
import { resumeOrganization, suspendOrganization } from '@/ee/services/organization-workspaces.service'
import { getAppOrigin } from '@/lib/app-origin'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { landingUrl } from '@/lib/site'
import { createServiceRoleClient } from '@/supabase/serviceRole'

// What an organization billed on its own pays and how it changes it: the subscription kept in step
// from Stripe's events, the number of workspaces it pays for, the card and the invoices on Stripe's
// portal. The credit it buys for its reserve is `organization-credit-purchase.service`.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

const CONSOLE_BILLING = `${CONSOLE_HOME}/billing`

// --- Stripe's events -----------------------------------------------------------------------------

// `customer.subscription.created|updated`. Stripe orders no event, so what is written is the subscription
// as it stands now: a late copy would undo a cut, or the raise that came after it. Before its checkout
// opened the organization there is nothing to keep in step. A subscription that took over another one,
// in another currency, is found by the one it replaced.
export async function applyOrganizationSubscription(event: Stripe.Subscription): Promise<void> {
    const supabase = createServiceRoleClient()
    const replaced = replacedSubscriptionId(event)
    const organization = (await organizationOfSubscription(supabase, event.id)) ?? (replaced ? await organizationOfSubscription(supabase, replaced) : null)
    if (organization) await keepInStep(supabase, organization, await stripe.subscriptions.retrieve(event.id))
}

async function keepInStep(supabase: Client, organization: BillingRow, subscription: Stripe.Subscription): Promise<void> {
    const trialEndsAt = standingColumns(subscription).trial_ends_at ?? organization.trial_ends_at
    const converting = !!trialEndsAt && !organization.trial_converted_at && (await firstInvoicePaid(subscription))
    const trial = { trial_ends_at: trialEndsAt, trial_converted_at: converting ? new Date().toISOString() : organization.trial_converted_at }
    await writeSubscription(supabase, organization, subscription, { trial_ends_at: trialEndsAt, ...(converting ? { trial_converted_at: trial.trial_converted_at } : {}) })

    if (converting) await reportWhiteLabelTrial('white_label_trial_converted', organization.id, subscription)
    const failed = failedFirstInvoice(subscription, trial)
    if (failed && !organization.ended_at) await reportWhiteLabelTrial('white_label_trial_failed', organization.id, subscription)
    if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) await endOrganization(supabase, organization)
    // Its failed invoice tells its owners how to come back: saying it is over would send them to a second
    // subscription.
    else if (failed) await endOrganization(supabase, organization, { tell: false })
    else if (subscription.status === 'active' && organization.ended_at) await reopenOrganization(supabase, organization)
}

// The invoice after the trial is paid. Not the $0 one that opened it, and not the status: Stripe moves
// a trial to `active` before it attempts the card.
async function firstInvoicePaid(subscription: Stripe.Subscription): Promise<boolean> {
    if (subscription.status !== 'active') return false
    const latest = subscription.latest_invoice
    const invoiceId = idOf(latest)
    if (!invoiceId) return false
    const invoice = typeof latest === 'object' && latest ? latest : await stripe.invoices.retrieve(invoiceId)
    return invoice.status === 'paid' && invoice.billing_reason !== 'subscription_create'
}

// The first invoice of a trial was refused: the organization never paid, so it stops at once instead of
// running on while Stripe tries the card again. A payment that lands later brings it back.
function failedFirstInvoice(subscription: Stripe.Subscription, trial: { trial_ends_at: string | null; trial_converted_at: string | null }): boolean {
    return (subscription.status === 'past_due' || subscription.status === 'incomplete') && isUnpaidTrial(trial)
}

// `customer.subscription.deleted`: a cancellation reached the end of its period, or Stripe gave up.
export async function endOrganizationSubscription(subscription: Stripe.Subscription): Promise<void> {
    const supabase = createServiceRoleClient()
    const holder = () => organizationOfSubscription(supabase, subscription.id)
    if (await replacedInAnotherCurrency(subscription, async () => !!(await holder()))) return
    const organization = await holder()
    if (!organization) return
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ subscription_status: subscription.status, cancel_at: null, scheduled_seats: null }).eq('id', organization.id)
    if (error) throw new Error(error.message)
    if (isUnpaidTrial(organization) && !organization.ended_at) await reportWhiteLabelTrial('white_label_trial_canceled', organization.id, subscription)
    await endOrganization(supabase, organization)
}

// Its workspaces stop and their machines are archived; 90 days later everything goes (30 for a trial never paid). Once: the date
// it ended is what the deletion counts from, and a replay must not push it back.
async function endOrganization(supabase: Client, organization: BillingRow, { tell = true }: { tell?: boolean } = {}): Promise<void> {
    if (organization.ended_at) return
    const { data: claimed, error } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ ended_at: new Date().toISOString(), deletion_notice_at: null })
        .eq('id', organization.id)
        .is('ended_at', null)
        .select('id')
    if (error) throw new Error(error.message)
    if (!claimed?.length) return
    if (organization.status === 'active') await suspendOrganization(supabase, organization.id, 'billing')
    if (tell) await noticeOrganizationSuspended(supabase, organization.id).catch(err => console.error('[organizations] the suspension email did not leave', organization.id, err))
}

// The invoice Stripe gave up on was paid after all: only an organization the billing suspended comes
// back, never one Rerun suspended by hand.
async function reopenOrganization(supabase: Client, organization: BillingRow): Promise<void> {
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ ended_at: null, deletion_notice_at: null }).eq('id', organization.id)
    if (error) throw new Error(error.message)
    if (organization.status !== 'active' && !isHeldByRerun(organization)) await resumeOrganization(supabase, organization.id)
}

// The invoice of a raise held while the bank asks for 3-D Secure: Stripe calls it failed, yet nothing
// is owed and the subscription is untouched.
function awaitsPendingUpdatePayment(subscription: Stripe.Subscription, invoice: Stripe.Invoice): boolean {
    if (!subscription.pending_update) return false
    return !!invoice.id && idOf(subscription.latest_invoice) === invoice.id
}

// Answers whether the invoice was an organization's, so the webhook leaves the plan's handlers alone.
export async function recordOrganizationInvoice(invoice: Stripe.Invoice, outcome: 'paid' | 'failed'): Promise<boolean> {
    const subscription = await subscriptionOfInvoice(invoice)
    if (!subscription || !isOrganizationSubscription(subscription)) return false
    if (outcome === 'failed' && awaitsPendingUpdatePayment(subscription, invoice)) return true
    const supabase = createServiceRoleClient()
    const organization = await organizationOfSubscription(supabase, subscription.id)
    if (!organization) return true
    await keepInStep(supabase, organization, subscription)
    if (outcome === 'failed' && invoice.attempt_count <= 1) {
        await noticeOrganizationPaymentFailed(supabase, organization.id, { first: failedFirstInvoice(subscription, organization), amountDueCents: invoice.amount_due, currency: invoice.currency, hostedUrl: invoice.hosted_invoice_url ?? null })
    }
    return true
}

// --- The console's Billing ------------------------------------------------------------------------

export type OrganizationBilling =
    | { mode: 'manual' }
    | {
          mode: 'stripe'
          status: OrganizationBillingStatus
          // Of every amount below, and of the invoices from the next one on.
          currency: Currency
          pendingCurrency: PendingCurrencyChange | null
          // Why it cannot change right now.
          currencyLock: CurrencyLock | null
          // Its quantity follows the workspaces that run: `seats` is then the ceiling it may open.
          prorated: boolean
          seats: number
          // What the amounts below are counted on: `seats`, unless prorated.
          billedSeats: number
          activeWorkspaces: number
          // Null with `monthlyCents` when Stripe did not tell the price: no amount beats a wrong one.
          workspaceCents: number | null
          // The tiers of the price it subscribed on, which a change of its count keeps.
          priceTiers: WhiteLabelStripeTier[] | null
          // The WhatsApp Pro and LinkedIn Pro slots it gives its workspaces, inside `monthlyCents`.
          proAppsCents: number
          // The Medium and Large machines its workspaces run on, inside `monthlyCents`.
          machinesCents: number
          monthlyCents: number | null
          // The changes of the month that wait for the next invoice, before tax. Null when Stripe did not tell.
          pendingCents: number | null
          periodEnd: string | null
          // While the free trial runs: when it ends and Stripe bills `seats`, which it holds only one of meanwhile.
          trialEndsAt: string | null
          cancelAt: string | null
          endedAt: string | null
          // When everything goes, for an organization whose subscription ended.
          deletionAt: string | null
          // A lower count asked for, in force once the month paid is over.
          scheduledSeats: { seats: number; date: string } | null
          // Null when prorated: no place is bought ahead.
          autoTopUp: AutoTopUp | null
          // Stripe's page of the invoice left to pay, for a payment that failed.
          invoiceUrl: string | null
          // Rerun's team suspended it: subscribing again would not bring it back.
          heldByRerun?: boolean
          card: SavedCard | null
      }

// The card, the workspaces the subscription bills (during the trial the organization holds fewer than
// that, so the row does not say it), the grid of its price and what holds its currency. Without a
// subscription, a new one would be on the formula.
type BilledSubscription = { card: SavedCard | null; seats: number | null; tiers: WhiteLabelStripeTier[] | null; pendingCents: number | null; pendingCurrency: PendingCurrencyChange | null; currencyLock: CurrencyLock | null; invoiceUrl: string | null }

async function subscriptionOf(row: BillingRow, currency: Currency): Promise<BilledSubscription> {
    const customerId = row.stripe_customer_id
    const unread: BilledSubscription = { card: null, seats: null, tiers: null, pendingCents: null, pendingCurrency: null, currencyLock: 'pending', invoiceUrl: null }
    if (!row.stripe_subscription_id || !customerId) return { ...unread, tiers: whiteLabelStripeTiers(currency), pendingCents: 0 }
    let subscription: Stripe.Subscription
    try {
        subscription = await stripe.subscriptions.retrieve(row.stripe_subscription_id, { expand: ['default_payment_method', 'items.data.price.tiers', 'latest_invoice', ...CURRENCY_LOCK_EXPAND] })
    } catch (err) {
        console.error('[organizations] could not read the subscription of an organization', row.id, err)
        return unread
    }
    const item = seatItemOf(subscription)
    const [card, tiers, lock, pendingCents] = await Promise.all([
        savedCard(subscription.default_payment_method) ?? customerCard(row.id, customerId),
        priceTiersOf(item, currency),
        organizationCurrencyLock(row, subscription),
        row.prorated_seats ? pendingChangesCents(row.id, customerId, subscription.id) : 0,
    ])
    return { seats: item?.quantity ?? null, card, tiers, pendingCents, pendingCurrency: pendingCurrencyChange(subscription), currencyLock: lock, invoiceUrl: openInvoiceUrl(subscription.latest_invoice) }
}

async function pendingChangesCents(organizationId: string, customer: string, subscriptionId: string): Promise<number | null> {
    try {
        return (await pendingItemsOf(customer, subscriptionId)).reduce((sum, item) => sum + item.amount, 0)
    } catch (err) {
        reportBestEffortFailure(err, 'organizations.pending-changes', { organizationId })
        return null
    }
}

// A lower count waiting for the end of the month would be paid for as if it had started.
async function organizationCurrencyLock(row: Pick<BillingRow, 'id' | 'scheduled_seats' | 'prorated_seats'>, subscription: Stripe.Subscription): Promise<CurrencyLock | null> {
    if (row.prorated_seats) return 'prorated'
    if (row.scheduled_seats !== null) return 'scheduled'
    try {
        return await currencyLock(subscription, otherCurrency(currencyOf(subscription.currency)))
    } catch (err) {
        reportBestEffortFailure(err, 'organizations.currency-lock', { organizationId: row.id })
        return 'pending'
    }
}

function openInvoiceUrl(invoice: Stripe.Subscription['latest_invoice']): string | null {
    return invoice && typeof invoice === 'object' && invoice.status === 'open' ? (invoice.hosted_invoice_url ?? null) : null
}

async function customerCard(organizationId: string, customerId: string): Promise<SavedCard | null> {
    try {
        const customer = await stripe.customers.retrieve(customerId, { expand: ['invoice_settings.default_payment_method'] })
        return customer.deleted ? null : savedCard(customer.invoice_settings?.default_payment_method ?? null)
    } catch (err) {
        console.error('[organizations] could not read the card of an organization', organizationId, err)
        return null
    }
}

export async function loadOrganizationBilling({ supabase, organization }: OrganizationContext): Promise<OrganizationBilling> {
    const row = await readBillingRow(supabase, organization.id)
    if (row.billing !== 'stripe') return { mode: 'manual' }
    // Over, it is sold again: in the currency of the person who looks, unless its apps still hold another one.
    const heldCurrency = row.ended_at && row.stripe_customer_id ? await billedCurrency(row.stripe_customer_id) : null
    const currency = row.ended_at ? (heldCurrency ?? (await requestCurrency())) : currencyOf(row.billing_currency)
    const [activeWorkspaces, { card, seats: quantity, tiers, pendingCents, invoiceUrl, pendingCurrency, currencyLock: lock }, proAppsCents, machinesCents] = await Promise.all([countActiveWorkspaces(supabase, row.id), subscriptionOf(row, currency), proAppsMonthlyCents(supabase, row.id, currency), machinesMonthlyCents(supabase, row.id, currency)])
    const trialing = row.subscription_status === 'trialing'
    const status = organizationBillingStatus(row)
    // Until its first payment an organization holds fewer workspaces than its subscription bills, and none
    // before its trial: the price is said for what it will pay.
    const held = isUnpaidTrial(row) ? (quantity ?? row.max_workspaces) : row.max_workspaces
    const seats = status === 'notStarted' ? WHITE_LABEL_MIN_WORKSPACES : held
    const billedSeats = row.prorated_seats ? (quantity ?? seats) : seats
    return {
        mode: 'stripe',
        status,
        currency,
        pendingCurrency: row.ended_at ? null : pendingCurrency,
        currencyLock: row.ended_at ? (heldCurrency && 'otherSubscription') : lock,
        prorated: row.prorated_seats,
        seats,
        billedSeats,
        activeWorkspaces,
        workspaceCents: tiers ? tieredWorkspaceCents(tiers, billedSeats) : null,
        priceTiers: tiers,
        proAppsCents,
        machinesCents,
        monthlyCents: tiers ? tieredMonthlyCents(tiers, billedSeats) + proAppsCents + machinesCents : null,
        pendingCents,
        periodEnd: row.current_period_end,
        trialEndsAt: trialing ? row.trial_ends_at : null,
        cancelAt: row.cancel_at,
        endedAt: row.ended_at,
        deletionAt: row.ended_at ? deletionDayOf(row.ended_at, row.deletion_notice_at, retentionDaysOf(row)).toISOString() : null,
        scheduledSeats: row.scheduled_seats !== null && row.current_period_end ? { seats: row.scheduled_seats, date: row.current_period_end } : null,
        autoTopUp: row.prorated_seats ? null : autoTopUpOf(row, seats),
        invoiceUrl,
        heldByRerun: isHeldByRerun(row),
        card,
    }
}

// --- How many workspaces it pays for --------------------------------------------------------------

export async function quoteOrganizationSeats({ supabase, organization }: OrganizationContext, seats: number): Promise<SeatsQuote> {
    return quoteSeats(supabase, organization.id, seats, { trial: 'quote' })
}

export type SeatsChange = { paymentClientSecret: string | null }

// From the console, where the owner confirms with their bank when it asks. A trial changes how many
// workspaces it pays for only by ending: the change is the first invoice.
export async function changeOrganizationSeats(ctx: OrganizationContext, seats: number): Promise<SeatsChange> {
    const { supabase, organization } = ctx
    const editable = await requireEditableSeats(supabase, organization.id)
    const { row, subscription, activeWorkspaces } = editable
    if (subscription.status !== 'trialing') return { paymentClientSecret: (await setPaidSeats(supabase, organization.id, seats, 'browser')).paymentClientSecret }

    assertSeats(seats, activeWorkspaces)
    const paymentClientSecret = await endOrganizationTrial(editable, seats)
    if (!paymentClientSecret) await keepInStep(supabase, row, await stripe.subscriptions.retrieve(subscription.id))
    return { paymentClientSecret }
}

export async function abandonOrganizationSeatsChange({ supabase, organization }: OrganizationContext): Promise<void> {
    await abandonHeldRaise(supabase, organization.id)
}

export async function keepOrganizationSeats({ supabase, organization }: OrganizationContext): Promise<void> {
    await keepPaidSeats(supabase, organization.id)
}

// "Pay now": the trial ends on the spot and the first invoice is charged, held while the bank asks for
// 3-D Secure. Its webhook lifts the cap of one workspace to `seats`.
async function endOrganizationTrial(editable: EditableSeats, seats: number): Promise<string | null> {
    return payFromConsole(editable, { items: [{ id: editable.item.id, quantity: seats }], trial_end: 'now', proration_behavior: 'none' }, editable.item.quantity ?? seats)
}

// --- The currency of its invoices -----------------------------------------------------------------

// Its workspaces, its add-ons and its trial run on as they are; the next invoice is the first one in the
// new currency.
export async function changeOrganizationCurrency({ supabase, organization }: OrganizationContext, currency: Currency): Promise<void> {
    const switched = await withSeatsLock(supabase, organization.id, async () => {
        const { row, subscription: held } = await requireEditableSeats(supabase, organization.id)
        if (currencyOf(held.currency) === currency) return true
        const subscription = await stripe.subscriptions.retrieve(held.id, { expand: CURRENCY_LOCK_EXPAND })
        if (await organizationCurrencyLock(row, subscription)) throw new AppError('currencyLocked')
        const replacement = await replaceInCurrency(subscription, currency).catch(async err => {
            const left = await stripe.subscriptions.retrieve(subscription.id)
            if (left.status !== 'canceled') throw err
            reportBestEffortFailure(err, 'organizations.currency-change-lost', { organizationId: row.id, subscription: subscription.id })
            await endOrganizationSubscription(withoutReplacedMark(left))
            throw new AppError('currencyChangeLost')
        })
        // The webhook of the new subscription writes it too: the change is made, whatever fails here.
        await writeSubscription(supabase, row, replacement.subscription).catch(err => reportBestEffortFailure(err, 'organizations.currency-change-sync', { organizationId: row.id }))
        return replacement.switched
    })
    if (!switched) throw new AppError('currencyChangeFailed')
}

// --- Stripe's portal: the card, the invoices, the cancellation -------------------------------------

const PORTAL_KIND = 'white_label'
let portalConfigurationId: string | null = null

// Its own configuration, found by its metadata or written once: the quantity is never changed there,
// since the console holds the rules a change has to follow.
async function portalConfiguration(): Promise<string> {
    if (portalConfigurationId) return portalConfigurationId
    const { data } = await stripe.billingPortal.configurations.list({ active: true, limit: 100 })
    const found = data.find(configuration => configuration.metadata?.kind === PORTAL_KIND)
    if (found) return (portalConfigurationId = found.id)
    const created = await stripe.billingPortal.configurations.create({
        business_profile: { headline: 'Rerun White Label', terms_of_service_url: landingUrl('/white-label-terms'), privacy_policy_url: landingUrl('/privacy') },
        features: {
            customer_update: { enabled: true, allowed_updates: ['address', 'email', 'name', 'tax_id'] },
            invoice_history: { enabled: true },
            payment_method_update: { enabled: true },
            subscription_cancel: { enabled: true, mode: 'at_period_end', proration_behavior: 'none', cancellation_reason: { enabled: true, options: ['too_expensive', 'missing_features', 'switched_service', 'unused', 'other'] } },
            subscription_update: { enabled: false },
        },
        metadata: { kind: PORTAL_KIND },
    })
    return (portalConfigurationId = created.id)
}

export async function createOrganizationPortalUrl({ supabase, organization }: OrganizationContext): Promise<string> {
    const row = await readBillingRow(supabase, organization.id)
    if (!row.stripe_customer_id) throw new AppError('organizationSubscriptionMissing')
    const session = await stripe.billingPortal.sessions.create({ customer: row.stripe_customer_id, configuration: await portalConfiguration(), return_url: `${await getAppOrigin()}${CONSOLE_BILLING}` })
    return session.url
}

// A cancellation asked for and not yet reached: taken back from the console, without the portal.
export async function keepOrganizationSubscription({ supabase, organization }: OrganizationContext): Promise<void> {
    const row = await readBillingRow(supabase, organization.id)
    if (!row.stripe_subscription_id || row.ended_at) throw new AppError('organizationSubscriptionMissing')
    const live = await stripe.subscriptions.retrieve(row.stripe_subscription_id)
    const params: Stripe.SubscriptionUpdateParams = live.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' }
    await keepInStep(supabase, row, await stripe.subscriptions.update(row.stripe_subscription_id, params))
}

// A new subscription for an organization whose last one ended, inside the 90 days: its workspaces come
// back when it is paid. Enough of them to hold every workspace it has not archived. Never sold to an
// organization Rerun's team suspended: paying would not bring it back.
export async function createOrganizationRenewalCheckout(ctx: OrganizationContext, workspaces: number, picked: Currency): Promise<{ url: string }> {
    const { supabase, organization, userId } = ctx
    const row = await readBillingRow(supabase, organization.id)
    if (row.billing !== 'stripe') throw new AppError('organizationBillingManual')
    if (isPlanNotStarted(row)) throw new AppError('organizationPlanNotStarted')
    // Stripe still tries the card: paying that invoice brings everything back, a second subscription would
    // bill twice.
    if (organizationBillingStatus(row) === 'paymentDue') throw new AppError('organizationInvoiceDue')
    if (!row.ended_at) throw new AppError('organizationStillSubscribed')
    if (isHeldByRerun(row)) throw new AppError('organizationSuspended')
    const activeWorkspaces = await countActiveWorkspaces(supabase, row.id)
    // Prorated, more of them may run than are sold alone: the quantity catches up with them once it is paid.
    const floor = row.prorated_seats ? clampWorkspaces(activeWorkspaces) : Math.max(WHITE_LABEL_MIN_WORKSPACES, activeWorkspaces)
    if (!Number.isInteger(workspaces) || workspaces < floor || workspaces > WHITE_LABEL_SELF_SERVE_MAX) throw new AppError('organizationWorkspaceCount', { min: floor, max: WHITE_LABEL_SELF_SERVE_MAX })

    // The accounts it gave its workspaces and their larger machines come back with them, paid with the
    // renewal. A line of Checkout carries no metadata: the seats and the add-ons are told apart by their price.
    const [proApps, machines] = await Promise.all([proAppSlotsOf(supabase, row.id), machineCountsOf(supabase, row.id)])
    const addOnLines = [...proAppItemsFor(proApps), ...machineItemsFor(machines)].filter(item => item.quantity > 0).map(({ price, quantity }) => ({ price: price(), quantity }))
    const metadata = organizationCheckoutMetadata({ userId, name: row.name, slug: organization.slug, workspaces, termsVersion: WHITE_LABEL_TERMS_VERSION, locale: await requestLocale(), organizationId: row.id, starts: false, color: null, iconUrl: null })
    const origin = await getAppOrigin()
    const checkout = await stripe.checkout.sessions.create({
        mode: 'subscription',
        ...(row.stripe_customer_id ? { customer: row.stripe_customer_id, customer_update: { address: 'auto', name: 'auto' } } : { customer_email: ctx.userEmail ?? undefined }),
        client_reference_id: userId,
        currency: row.stripe_customer_id ? await saleCurrency(row.stripe_customer_id, picked) : picked,
        line_items: [{ price: whiteLabelPriceId(), quantity: workspaces }, ...addOnLines],
        payment_method_types: ['card'],
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        ...whiteLabelSubscriptionConsent(landingUrl('/white-label-terms')),
        subscription_data: { metadata, description: `Rerun White Label: ${row.name}` },
        metadata,
        success_url: `${origin}${START_DONE_PATH}?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${origin}${CONSOLE_BILLING}`,
    })
    if (!checkout.url) throw new Error('Stripe did not return a checkout URL')
    return { url: checkout.url }
}
