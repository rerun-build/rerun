import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { currencyOf, reportBestEffortFailure, tieredMonthlyCents, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_TRIAL_WORKSPACES, type Currency, type WhiteLabelStripeTier } from '@rerun/contracts'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { withPaidTime, type PaidTime } from '@/ee/lib/billing/currency-change'
import { assertSubscriptionEditable } from '@/ee/lib/billing/organization-items'
import { heldSeats, standingColumns, type HeldSeats } from '@/ee/lib/billing/organization-seats'
import { everyItem, idOf, stripe } from '@/ee/lib/billing/stripe'
import { isUnpaidTrial, seatItemOf } from '@/ee/lib/billing/white-label'
import { updateWithPayment } from '@/ee/services/billing'
import { countActiveWorkspaces } from '@/ee/services/organization-context.service'
import { machinesMonthlyCents } from '@/ee/services/organization-machines.service'
import { proAppsMonthlyCents } from '@/ee/services/organization-pro-apps.service'
import { chargeRefusalOf } from '@/lib/charge-refusal'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// How many client workspaces an organization pays for: the price of another count, a raise charged at
// once, a cut that waits for the end of the month paid. The console, the API and the auto top-up all
// change it here, one at a time per organization.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']

const BILLING_COLUMNS = [
    'id',
    'name',
    'status',
    'billing',
    'max_workspaces',
    'scheduled_seats',
    'prorated_seats',
    'stripe_customer_id',
    'stripe_subscription_id',
    'subscription_status',
    'billing_currency',
    'current_period_end',
    'cancel_at',
    'ended_at',
    'deletion_notice_at',
    'suspended_by',
    'trial_ends_at',
    'trial_converted_at',
    'auto_top_up_enabled',
    'auto_top_up_threshold',
    'auto_top_up_batch',
    'auto_top_up_max',
    'auto_top_up_paused_at',
    'auto_top_up_limit_noticed_at',
] as const

export type BillingRow = Pick<Database['public']['Tables']['organizations']['Row'], (typeof BILLING_COLUMNS)[number]>

export async function readBillingRow(supabase: Client, organizationId: string): Promise<BillingRow> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', BILLING_COLUMNS, { id: organizationId })
    if (error) throw new Error(error.message)
    if (!data) throw new AppError('organizationNotFound')
    return data
}

export async function organizationOfSubscription(supabase: Client, subscriptionId: string): Promise<BillingRow | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', BILLING_COLUMNS, { stripe_subscription_id: subscriptionId })
    if (error) throw new Error(error.message)
    return data
}

// The row brought to what the subscription says now. A new count lets the auto top-up tell its owners
// again when it reaches its ceiling. `trial`: what this very event settled about its free trial.
export async function writeSubscription(supabase: Client, row: BillingRow, subscription: Stripe.Subscription, trial: Partial<Pick<BillingRow, 'trial_ends_at' | 'trial_converted_at'>> = {}): Promise<void> {
    const { data, error } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ ...standingColumns(subscription), ...trial, ...(row.prorated_seats ? {} : placesColumns(row, { ...row, ...trial }, subscription)) })
        .eq('id', row.id)
        .eq('prorated_seats', row.prorated_seats)
        .select('id')
    if (error) throw new Error(error.message)
    if (data?.length) return
    // Turned prorated, or back, since `row` was read: its maximum is no longer the same thing.
    const current = await readBillingRow(supabase, row.id)
    if (current.prorated_seats !== row.prorated_seats) await writeSubscription(supabase, current, subscription, trial)
}

function placesColumns(row: BillingRow, settled: BillingRow, subscription: Stripe.Subscription): OrganizationUpdate {
    const { seats, scheduled } = heldSeats(settled, subscription)
    // Until its first invoice is paid, an organization keeps what its trial held: Stripe calls the
    // subscription `active` an hour before it charges the card.
    const maxWorkspaces = isUnpaidTrial(settled) ? Math.min(seats, WHITE_LABEL_TRIAL_WORKSPACES) : seats
    return { max_workspaces: maxWorkspaces, scheduled_seats: scheduled, ...(maxWorkspaces === row.max_workspaces ? {} : { auto_top_up_limit_noticed_at: null }) }
}

// --- One change at a time -------------------------------------------------------------------------

const LEASE_MS = 60_000
const LEASE_WAIT_MS = 30_000
const LEASE_POLL_MS = 250
const RELEASED = new Date(0).toISOString()

// Two people, or a burst of calls, never pay for the same places twice: each reads Stripe and the row
// once the one before is done. A lease left by a process that died lapses by itself.
export async function withSeatsLock<T>(supabase: Client, organizationId: string, work: () => Promise<T>): Promise<T> {
    const until = await takeLease(supabase, organizationId)
    try {
        return await work()
    } finally {
        const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ seats_locked_until: RELEASED }).eq('id', organizationId).eq('seats_locked_until', until)
        if (error) reportBestEffortFailure(error, 'organizations.seats-lease', { organizationId })
    }
}

async function takeLease(supabase: Client, organizationId: string): Promise<string> {
    const deadline = Date.now() + LEASE_WAIT_MS
    for (;;) {
        const now = Date.now()
        const until = new Date(now + LEASE_MS).toISOString()
        const { data, error } = await supabase.from('organizations').update<OrganizationUpdate>({ seats_locked_until: until }).eq('id', organizationId).lt('seats_locked_until', new Date(now).toISOString()).select('id')
        if (error) throw new Error(error.message)
        if (data?.length) return until
        if (now >= deadline) throw new AppError('organizationSeatsBusy')
        await new Promise(resolve => setTimeout(resolve, LEASE_POLL_MS))
    }
}

// --- Reading what it pays for ---------------------------------------------------------------------

export type EditableSeats = { row: BillingRow; subscription: Stripe.Subscription; item: Stripe.SubscriptionItem; activeWorkspaces: number } & HeldSeats

// Between the end of its trial and its first payment, Stripe already calls the subscription `active`: an
// invoice paid for anything else would pass for that payment.
export async function requireEditableSeats(supabase: Client, organizationId: string): Promise<EditableSeats> {
    const row = await readBillingRow(supabase, organizationId)
    if (row.billing !== 'stripe') throw new AppError('organizationBillingManual')
    if (!row.stripe_subscription_id) throw new AppError('organizationPlanNotStarted')
    const [subscription, activeWorkspaces] = await Promise.all([stripe.subscriptions.retrieve(row.stripe_subscription_id, { expand: ['items.data.price.tiers'] }), countActiveWorkspaces(supabase, row.id)])
    assertSubscriptionEditable(subscription)
    if (subscription.status !== 'trialing' && isUnpaidTrial(row)) throw new AppError('organizationSubscriptionNotActive')
    const item = seatItemOf(subscription)
    if (!item) throw new AppError('organizationSubscriptionMissing')
    return { row, subscription, item, activeWorkspaces, ...heldSeats(row, subscription) }
}

// Prorated, there is no place to buy ahead, to give up or to keep.
export async function requireSellableSeats(supabase: Client, organizationId: string): Promise<EditableSeats> {
    const editable = await requireEditableSeats(supabase, organizationId)
    if (editable.row.prorated_seats) throw new AppError('organizationBillingManual')
    return editable
}

// Never under the minimum nor under the workspaces running now, never above what is sold alone.
export function assertSeats(seats: number, activeWorkspaces: number): void {
    if (!Number.isInteger(seats) || seats > WHITE_LABEL_SELF_SERVE_MAX) throw new AppError('organizationSeatsAboveMax', { max: WHITE_LABEL_SELF_SERVE_MAX })
    const floor = Math.max(WHITE_LABEL_MIN_WORKSPACES, activeWorkspaces)
    if (seats < floor) throw new AppError(activeWorkspaces > WHITE_LABEL_MIN_WORKSPACES ? 'organizationSeatsBelowActive' : 'organizationWorkspaceCount', { count: activeWorkspaces, min: WHITE_LABEL_MIN_WORKSPACES, max: WHITE_LABEL_SELF_SERVE_MAX })
}

// An agency keeps the price it subscribed on, and that price's tiers once the formula has moved on: the
// console counts on them so it says what Stripe charges. A price's amounts never change, so its tiers
// are read once per process. On a subscription in another currency than the price's own, Stripe still shows
// the price's: the amounts it bills are in its options. Null when Stripe does not tell them: the formula
// may no longer be its price.
const tiersByPrice = new Map<string, WhiteLabelStripeTier[]>()

function tiersOfPrice(price: Stripe.Price, currency: Currency): WhiteLabelStripeTier[] | null {
    const amounts = price.currency === currency ? price : price.currency_options?.[currency]
    if (!amounts) return null
    if (price.billing_scheme === 'tiered') {
        const tiers = (amounts.tiers ?? []).flatMap(tier => (typeof tier.unit_amount === 'number' ? [{ up_to: tier.up_to ?? ('inf' as const), unit_amount: tier.unit_amount }] : []))
        return tiers.length ? tiers : null
    }
    return typeof amounts.unit_amount === 'number' ? [{ up_to: 'inf', unit_amount: amounts.unit_amount }] : null
}

export async function priceTiersOf(item: Stripe.SubscriptionItem | null, currency: Currency): Promise<WhiteLabelStripeTier[] | null> {
    const price = item?.price
    if (!price) return null
    const key = `${price.id}:${currency}`
    const known = tiersByPrice.get(key)
    if (known) return known
    try {
        const complete = price.currency === currency && (price.billing_scheme !== 'tiered' || !!price.tiers)
        const expand = price.currency === currency ? ['tiers'] : [`currency_options.${currency}.tiers`]
        const tiers = tiersOfPrice(complete ? price : await stripe.prices.retrieve(price.id, { expand }), currency)
        if (tiers) tiersByPrice.set(key, tiers)
        return tiers
    } catch (err) {
        console.error('[organizations] could not read the tiers of a white label price', price.id, err)
        return null
    }
}

// On the grid of its own price, with the Pro apps accounts it gives and its larger machines.
export async function monthlyCentsAt(supabase: Client, organizationId: string, { item, subscription }: Pick<EditableSeats, 'item' | 'subscription'>, seats: number): Promise<number> {
    const currency = currencyOf(subscription.currency)
    const [tiers, proApps, machines] = await Promise.all([priceTiersOf(item, currency), proAppsMonthlyCents(supabase, organizationId, currency), machinesMonthlyCents(supabase, organizationId, currency)])
    if (!tiers) throw new Error(`The tiers of the white label price of organization ${organizationId} could not be read`)
    return tieredMonthlyCents(tiers, seats) + proApps + machines
}

// The changes of a subscription that wait for an invoice to draw them.
export async function pendingItemsOf(customer: string, subscriptionId: string): Promise<Stripe.InvoiceItem[]> {
    const waiting = await everyItem(stripe.invoiceItems.list({ customer, pending: true, limit: 100 }))
    return waiting.filter(item => idOf(item.parent?.subscription_details?.subscription) === subscriptionId)
}

// --- The price of another count -------------------------------------------------------------------

export type SeatsQuote = {
    seats: number
    currency: Currency
    direction: 'up' | 'down' | 'same'
    // Paying now ends the free trial: `dueNowCents` is the whole first invoice.
    endsTrial: boolean
    // A raise is charged now, prorated, tax included; a cut charges nothing now.
    dueNowCents: number
    // Before tax, with the Pro apps accounts it gives and its larger machines.
    nextMonthlyCents: number
    // When a cut starts.
    periodEnd: string | null
}

export async function quoteSeats(supabase: Client, organizationId: string, seats: number, { trial }: { trial: 'quote' | 'refuse' }): Promise<SeatsQuote> {
    const editable = await requireSellableSeats(supabase, organizationId)
    const trialing = editable.subscription.status === 'trialing'
    if (trialing && trial === 'refuse') throw new AppError('organizationTrialRunning')
    if (trialing || seats !== editable.seats) assertSeats(seats, editable.activeWorkspaces)
    const raises = seats > editable.seats
    const [dueNowCents, monthlyCents] = await Promise.all([trialing ? trialEndDueCents(editable, seats) : raises ? raiseDueCents(editable, seats) : 0, monthlyCentsAt(supabase, organizationId, editable, seats)])
    const direction = trialing || raises ? 'up' : seats < editable.seats ? 'down' : 'same'
    return { seats, currency: currencyOf(editable.subscription.currency), direction, endsTrial: trialing, dueNowCents, nextMonthlyCents: monthlyCents, periodEnd: trialing ? null : editable.row.current_period_end }
}

function customerOf({ row, subscription }: EditableSeats): string | undefined {
    return row.stripe_customer_id ?? idOf(subscription.customer) ?? undefined
}

// The seats brought to `quantity`, with what was paid for the ones held before a change of currency taken off.
function raiseOf({ subscription, item, seats }: EditableSeats, quantity: number): PaidTime {
    const paidFor = { ...subscription, items: { ...subscription.items, data: subscription.items.data.map(each => (each.id === item.id ? { ...each, quantity: seats } : each)) } }
    return withPaidTime(paidFor, [{ id: item.id, quantity }])
}

function previewRaise(editable: EditableSeats, items: Stripe.InvoiceCreatePreviewParams.SubscriptionDetails.Item[], paid: Partial<PaidTime['previewItems']> = {}): Promise<Stripe.Invoice> {
    return stripe.invoices.createPreview({
        customer: customerOf(editable),
        subscription: editable.subscription.id,
        subscription_details: { items, proration_behavior: 'always_invoice' },
        ...paid,
    })
}

// With a cut scheduled, Stripe already carries the lower quantity: a preview would charge again the
// places paid until the end of the month, so their part is taken off.
async function raiseDueCents(editable: EditableSeats, seats: number): Promise<number> {
    if (editable.scheduled === null) {
        const { items, previewItems } = raiseOf(editable, seats)
        const preview = await previewRaise(editable, items, previewItems)
        return Math.max(preview.amount_due ?? preview.total, 0)
    }
    const [target, paid] = await Promise.all([seats, editable.seats].map(quantity => previewRaise(editable, [{ id: editable.item.id, quantity }])))
    const credit = Math.min(target.starting_balance ?? 0, 0)
    return Math.max(target.total - paid.total + credit, 0)
}

// The trial ends now on `seats` workspaces: the whole first invoice is due, tax included, and the next
// one comes a month later.
async function trialEndDueCents(editable: EditableSeats, seats: number): Promise<number> {
    const preview = await stripe.invoices.createPreview({
        customer: customerOf(editable),
        subscription: editable.subscription.id,
        subscription_details: { items: [{ id: editable.item.id, quantity: seats }], trial_end: 'now', proration_behavior: 'none' },
    })
    return Math.max(preview.amount_due ?? preview.total, 0)
}

// --- Changing it ----------------------------------------------------------------------------------

// `browser`: the owner is there to confirm with the bank, so Stripe holds the raise until they do.
// `offSession`: nobody is, so a raise that is not paid at once is refused.
export type PaidBy = 'browser' | 'offSession'

export type SeatsRaise = { paymentClientSecret: string | null; chargedCents: number }

// The cut a raise replaced, kept on the subscription while the bank holds that raise: Stripe drops it
// with the payment, and `restoreScheduledCut` puts the cut back when nobody pays.
const CUT_ON_HOLD_KEY = 'seats_cut_on_hold'

async function setQuantity({ subscription, item }: EditableSeats, quantity: number, metadata?: Stripe.MetadataParam): Promise<void> {
    await stripe.subscriptions.update(subscription.id, { items: [{ id: item.id, quantity }], proration_behavior: 'none', ...(metadata ? { metadata } : {}) })
}

// The owner pays from the console. Stripe also holds a change whose card was declined, and nothing else
// could be changed for the 23 hours it waits: writing `quantity` again drops it and voids its invoice.
export async function payFromConsole(editable: EditableSeats, params: Stripe.SubscriptionUpdateParams, quantity: number): Promise<string | null> {
    try {
        return await updateWithPayment(editable.subscription.id, params)
    } catch (err) {
        const { pending_update: held } = await stripe.subscriptions.retrieve(editable.subscription.id)
        if (!held) throw err
        await setQuantity(editable, quantity)
        throw new AppError('chargeRefused')
    }
}

// Bills the places above the ones paid for, prorated, and drops the cut that was scheduled. Refused, it
// leaves everything as it was. The quantity is first brought back to what is paid: from the lower one, a
// subscription in Stripe's classic billing mode is charged again for the places in between. Under the lock.
export async function raiseSeats(editable: EditableSeats, seats: number, paidBy: PaidBy): Promise<SeatsRaise> {
    const { subscription, scheduled } = editable
    const { items, invoiceItems } = raiseOf(editable, seats)
    if (scheduled !== null) await setQuantity(editable, editable.seats, { [CUT_ON_HOLD_KEY]: String(scheduled) })
    const params: Stripe.SubscriptionUpdateParams = { items, ...invoiceItems, proration_behavior: 'always_invoice', ...(scheduled !== null ? { metadata: { [CUT_ON_HOLD_KEY]: '' } } : {}) }
    try {
        if (paidBy === 'browser') return { paymentClientSecret: await payFromConsole(editable, params, editable.seats), chargedCents: 0 }
        const raised = await stripe.subscriptions.update(subscription.id, { ...params, payment_behavior: 'error_if_incomplete', expand: ['latest_invoice'] })
        const invoice = typeof raised.latest_invoice === 'object' ? raised.latest_invoice : null
        return { paymentClientSecret: null, chargedCents: invoice?.amount_paid ?? 0 }
    } catch (err) {
        if (scheduled !== null) {
            await setQuantity(editable, scheduled, { [CUT_ON_HOLD_KEY]: '' }).catch(restoreError => reportBestEffortFailure(restoreError, 'organizations.scheduled-cut', { organizationId: editable.row.id, scheduled }))
        }
        const refusal = chargeRefusalOf(err)
        throw refusal ? new AppError(refusal === 'needsConfirmation' ? 'organizationSeatsConfirm' : 'chargeRefused') : err
    }
}

// The row as the subscription now stands, right after a change: the webhook says it again.
export async function refreshSeats(supabase: Client, { row, subscription }: Pick<EditableSeats, 'row' | 'subscription'>): Promise<void> {
    await writeSubscription(supabase, row, await stripe.subscriptions.retrieve(subscription.id))
}

// The total it pays for, never "so many more": asking twice for the same number changes and charges
// nothing the second time. A raise is charged now; fewer wait for the end of the month paid; the number
// paid for today cancels a cut.
export async function setPaidSeats(supabase: Client, organizationId: string, seats: number, paidBy: PaidBy): Promise<SeatsRaise> {
    return withSeatsLock(supabase, organizationId, async () => {
        const editable = await requireSellableSeats(supabase, organizationId)
        if (editable.subscription.status === 'trialing') throw new AppError('organizationTrialRunning')
        if (seats !== editable.seats) assertSeats(seats, editable.activeWorkspaces)

        let raise: SeatsRaise = { paymentClientSecret: null, chargedCents: 0 }
        if (seats > editable.seats) raise = await raiseSeats(editable, seats, paidBy)
        else if (seats !== (editable.scheduled ?? editable.seats)) await setQuantity(editable, seats)
        if (!raise.paymentClientSecret) await refreshSeats(supabase, editable)
        return raise
    })
}

// "Keep them": the cut that was to come is dropped, and nothing is charged for places already paid.
export async function keepPaidSeats(supabase: Client, organizationId: string): Promise<void> {
    await withSeatsLock(supabase, organizationId, async () => {
        const editable = await requireSellableSeats(supabase, organizationId)
        if (editable.scheduled !== null) await setQuantity(editable, editable.seats)
        await refreshSeats(supabase, editable)
    })
}

// A workspace opened after a cut was asked for: the cut stops at the workspaces that run, so the next
// month never starts with more of them than it pays for.
export async function fitScheduledCut(supabase: Client, organizationId: string): Promise<void> {
    const before = await readBillingRow(supabase, organizationId)
    if (before.scheduled_seats === null || (await countActiveWorkspaces(supabase, organizationId)) <= before.scheduled_seats) return
    await withSeatsLock(supabase, organizationId, async () => {
        const editable = await requireEditableSeats(supabase, organizationId)
        if (editable.scheduled === null || editable.activeWorkspaces <= editable.scheduled) return
        await setQuantity(editable, Math.min(editable.activeWorkspaces, editable.seats))
        await refreshSeats(supabase, editable)
    })
}

// The raise the bank held is over: `abandoned` when the owner did not confirm it, else expired. The cut it
// had replaced comes back. Paid in the meantime, it is no longer held and there is nothing to undo.
async function endHeldRaise(supabase: Client, organizationId: string, subscriptionId: string, abandoned: boolean): Promise<void> {
    await withSeatsLock(supabase, organizationId, async () => {
        const subscription = await stripe.subscriptions.retrieve(subscriptionId)
        const item = seatItemOf(subscription)
        if (!item || !!subscription.pending_update !== abandoned) return
        const cut = Number(subscription.metadata?.[CUT_ON_HOLD_KEY] || Number.NaN)
        const hasCut = Number.isInteger(cut)
        if (!abandoned && !hasCut) return
        const row = await readBillingRow(supabase, organizationId)
        const activeWorkspaces = await countActiveWorkspaces(supabase, row.id)
        const editable: EditableSeats = { row, subscription, item, activeWorkspaces, ...heldSeats(row, subscription) }
        const paid = item.quantity ?? editable.seats
        if (hasCut) await setQuantity(editable, Math.min(Math.max(cut, activeWorkspaces), paid), { [CUT_ON_HOLD_KEY]: '' })
        else await setQuantity(editable, paid)
        await refreshSeats(supabase, editable)
    })
}

// Stripe holds a raise nobody confirmed for 23 hours, and refuses every other change until then: dropped at
// once, the owner can try again.
export async function abandonHeldRaise(supabase: Client, organizationId: string): Promise<void> {
    const { stripe_subscription_id: subscriptionId } = await readBillingRow(supabase, organizationId)
    if (subscriptionId) await endHeldRaise(supabase, organizationId, subscriptionId, true)
}

// `customer.subscription.pending_update_expired`: the owner left without an answer to the bank.
export async function restoreScheduledCut(event: Stripe.Subscription): Promise<void> {
    const supabase = createServiceRoleClient()
    const organization = await organizationOfSubscription(supabase, event.id)
    if (organization) await endHeldRaise(supabase, organization.id, event.id, false)
}
