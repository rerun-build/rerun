import 'server-only'
import { APP_PLATFORMS, APPS_SETUP_STEP_IDS, MOBILE_APP_PLATFORMS, PACK_PLATFORMS, reportBestEffortFailure, stepsOfPack, WHITE_LABEL_APPS_COMMITMENT_MONTHS, type AppPlatform, type AppsSetupStepId, type Currency, type OrganizationAppStatus, type WhiteLabelAppsPack } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import { headers } from 'next/headers'
import type Stripe from 'stripe'

import type { Database, Json } from '@/app/api/database.types'
import type { AppsSetupStep, AppsState, OrganizationApp } from '@/ee/components/organization/apps/types'
import { appsPackMetadata, appsPackPriceId, appsPackSetupPriceId, isAppsPack, isAppsPackSubscription, isBillingInterval, readAppsPackMetadata, type AppsPackMetadata } from '@/ee/lib/billing/apps-pack'
import { addMonthsOnDay } from '@/ee/lib/billing/cancel-flow'
import { appsPackSubscriptionConsent } from '@/ee/lib/billing/consent'
import { saleCurrency } from '@/ee/lib/billing/currency'
import { subscriptionCancelAtIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { idOf, stripe, subscriptionOfInvoice } from '@/ee/lib/billing/stripe'
import { ENDED_SUBSCRIPTION_STATUSES, isPlanNotStarted } from '@/ee/lib/billing/white-label'
import { CONSOLE_HOME } from '@/ee/lib/organizations/console-routes'
import { noticeAppsPackStarted } from '@/ee/services/organization-billing-notices.service'
import { forgetOrganizationBrands } from '@/ee/services/organization-brand.service'
import type { OrganizationContext } from '@/ee/services/organization-context.service'
import { ensureOrganizationStripeCustomer } from '@/ee/services/organization-credit-purchase.service'
import { AppError } from '@/lib/i18n/action-error'
import { requestOrigin } from '@/lib/request-host'
import { landingUrl } from '@/lib/site'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectAll, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { APPS_SETUP_EMAIL, APPS_SETUP_STEPS, appsSetupHref } from '@rerun/cloud/apps-setup'
import { announceAppsPack } from '@rerun/cloud/organizations.server'

// An agency's own apps under its brand (RER-1254): the pack it buys from its console, yearly or monthly, the steps
// of their setup and each app of the pack. Rerun's team ticks the steps and writes where each app stands
// from the admin; nothing reads the stores.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
type OrganizationAppInsert = Database['public']['Tables']['organization_apps']['Insert']

const PACK_COLUMNS = ['id', 'name', 'billing', 'apps_pack', 'apps_pack_subscription_id', 'apps_pack_period_end', 'apps_pack_cancel_at', 'apps_setup'] as const

async function readPack(supabase: Client, organizationId: string) {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', PACK_COLUMNS, { id: organizationId })
    if (error) throw new Error(`Failed to read the apps pack of an organization: ${error.message}`)
    if (!data) throw new AppError('invalidRequest')
    return data
}

// The steps done, each id with the moment it was. Anything else stored there is ignored.
function doneSteps(setup: Json): Partial<Record<AppsSetupStepId, string>> {
    if (!setup || typeof setup !== 'object' || Array.isArray(setup)) return {}
    const done: Partial<Record<AppsSetupStepId, string>> = {}
    for (const id of APPS_SETUP_STEP_IDS) {
        const at = setup[id]
        if (typeof at === 'string') done[id] = at
    }
    return done
}

function guideUrlOf(slug: string | null): string | null {
    if (slug === null) return null
    const href = appsSetupHref(slug)
    return href ? landingUrl(href) : null
}

function appsSetupStepsOf(pack: WhiteLabelAppsPack, setup: Json): AppsSetupStep[] {
    const done = doneSteps(setup)
    return stepsOfPack(APPS_SETUP_STEPS, pack).map(({ id, owner, platforms, guide }) => ({ id, owner, platforms, doneAt: done[id] ?? null, guideUrl: guideUrlOf(guide) }))
}

function isAppPlatform(value: string): value is AppPlatform {
    return (APP_PLATFORMS as readonly string[]).includes(value)
}

async function readApps(supabase: Client, organizationId: string): Promise<OrganizationApp[]> {
    const { data, error } = await selectAll(supabase, 'organization_apps', ['platform', 'status', 'version', 'url'] as const, { organization_id: organizationId })
    if (error) throw new Error(`Failed to read the apps of an organization: ${error.message}`)
    return data.flatMap(row => (isAppPlatform(row.platform) ? [{ platform: row.platform, status: row.status as OrganizationAppStatus, version: row.version, url: row.url }] : []))
}

// One line per platform of the pack, in the pack's order: a platform Rerun's team has not written about
// yet is being prepared.
function appsOfPack(pack: WhiteLabelAppsPack, apps: OrganizationApp[]): OrganizationApp[] {
    return PACK_PLATFORMS[pack].map(platform => apps.find(app => app.platform === platform) ?? { platform, status: 'preparing', version: null, url: null })
}

async function readUsage(supabase: Client, organizationId: string, pack: WhiteLabelAppsPack): Promise<{ installs: number; active7d: number }> {
    if (!PACK_PLATFORMS[pack].some(platform => MOBILE_APP_PLATFORMS.includes(platform))) return { installs: 0, active7d: 0 }
    const { data, error } = await supabase.rpc('organization_app_usage', { p_organization_id: organizationId })
    if (error) throw new Error(`Failed to count the people of an organization's apps: ${error.message}`)
    const row = data?.[0]
    return { installs: Number(row?.installs ?? 0), active7d: Number(row?.active_7d ?? 0) }
}

export async function loadOrganizationApps({ supabase, organization }: Pick<OrganizationContext, 'supabase' | 'organization'>): Promise<AppsState> {
    const row = await readPack(supabase, organization.id)
    const pack = isAppsPack(row.apps_pack) ? row.apps_pack : null
    if (!pack) return { kind: 'offer', manual: row.billing !== 'stripe' }
    const [apps, usage] = await Promise.all([readApps(supabase, row.id), readUsage(supabase, row.id, pack)])
    const endsAt = row.apps_pack_cancel_at
    return { kind: 'owned', pack, renewsAt: endsAt ? null : row.apps_pack_period_end, endsAt, steps: appsSetupStepsOf(pack, row.apps_setup), apps: appsOfPack(pack, apps), usage, setupEmail: APPS_SETUP_EMAIL }
}

// Paid on a Stripe Checkout page, for a year or monthly, by an agency that pays Rerun on its own. One
// billed by hand asks instead (`requestAppsPack`). Monthly, the setup is a one-time line: Stripe bills
// it with the first invoice only.
export async function createAppsPackCheckout(ctx: OrganizationContext, pack: unknown, interval: unknown, currency?: Currency): Promise<{ url: string }> {
    if (!isAppsPack(pack) || !isBillingInterval(interval)) throw new AppError('invalidRequest')
    const row = await readPack(ctx.supabase, ctx.organization.id)
    if (row.billing !== 'stripe') throw new AppError('organizationBillingManual')
    if (isPlanNotStarted(ctx.organization)) throw new AppError('organizationPlanNotStarted')
    if (row.apps_pack) throw new AppError('organizationAppsPackOwned')
    // Its subscription went unpaid: paying that invoice brings the pack back, a second one would bill twice.
    if (row.apps_pack_subscription_id) throw new AppError('organizationStillSubscribed')

    const customer = await ensureOrganizationStripeCustomer(ctx)
    // Back to the tab it was bought from, on the host the team is using: the console may be served on
    // the agency's own domain.
    const page = `${requestOrigin(await headers())}${CONSOLE_HOME}/apps`
    const metadata = appsPackMetadata({ organizationId: row.id, pack, interval, userId: ctx.userId })
    const lineItems = [{ price: appsPackPriceId(pack, interval), quantity: 1 }, ...(interval === 'monthly' ? [{ price: appsPackSetupPriceId(pack), quantity: 1 }] : [])]
    const checkout = await stripe.checkout.sessions.create({
        mode: 'subscription',
        customer,
        currency: await saleCurrency(customer, currency),
        customer_update: { address: 'auto', name: 'auto' },
        client_reference_id: ctx.userId,
        line_items: lineItems,
        payment_method_types: ['card'],
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        ...appsPackSubscriptionConsent(landingUrl('/white-label-terms'), interval),
        subscription_data: { metadata, description: `Rerun apps: ${row.name}` },
        metadata,
        success_url: `${page}?apps=success`,
        cancel_url: page,
    })
    if (!checkout.url) throw new Error('Stripe did not return a checkout URL')
    return { url: checkout.url }
}

export async function requestAppsPack(ctx: OrganizationContext, pack: unknown, interval: unknown): Promise<void> {
    if (!isAppsPack(pack) || !isBillingInterval(interval)) throw new AppError('invalidRequest')
    const row = await readPack(ctx.supabase, ctx.organization.id)
    if (row.billing === 'stripe') throw new AppError('invalidRequest')
    if (row.apps_pack) throw new AppError('organizationAppsPackOwned')
    await announceAppsPack({ organizationId: row.id, name: row.name, pack, interval, email: ctx.userEmail, paid: false })
}

const NO_PACK: OrganizationUpdate = { apps_pack: null, apps_pack_subscription_id: null, apps_pack_period_end: null, apps_pack_cancel_at: null }

// `unpaid` is no end at Stripe: its invoice can still be paid, and the pack comes back on the
// subscription it keeps.
function packColumnsOf(subscription: Stripe.Subscription, pack: WhiteLabelAppsPack): OrganizationUpdate {
    if (subscription.status === 'unpaid') return { ...NO_PACK, apps_pack_subscription_id: subscription.id }
    if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) return NO_PACK
    return { apps_pack: pack, apps_pack_subscription_id: subscription.id, apps_pack_period_end: subscriptionPeriodEndIso(subscription), apps_pack_cancel_at: subscriptionCancelAtIso(subscription) }
}

// The checkout of the pack went through: the organization gets it, its owners the guide, the team the
// news. Only this event takes a subscription on; the others only follow the one the organization holds.
export async function deliverAppsPackCheckout(session: Stripe.Checkout.Session): Promise<void> {
    const subscriptionId = idOf(session.subscription)
    if (!subscriptionId) return
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    const meta = readAppsPackMetadata(subscription.metadata)
    if (!meta) return

    const supabase = createServiceRoleClient()
    const row = await readPack(supabase, meta.organizationId)
    const email = session.customer_details?.email ?? null
    // Two checkouts opened before the first was paid, both paid: the pack keeps the subscription it
    // holds, and the team cancels and refunds the other, which nothing here would follow.
    if (row.apps_pack_subscription_id && row.apps_pack_subscription_id !== subscription.id) {
        await announceAppsPack({ organizationId: row.id, name: row.name, pack: meta.pack, interval: meta.interval, email, paid: true, duplicateOf: row.apps_pack_subscription_id, subscriptionId: subscription.id })
        return
    }
    const columns = packColumnsOf(subscription, meta.pack)
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>(columns).eq('id', row.id)
    if (error) throw new Error(`Failed to turn the apps pack on: ${error.message}`)
    if (row.apps_pack_subscription_id === subscription.id || !columns.apps_pack) return

    // The pack is already written: a notice that fails is reported, never taken for a failed delivery.
    const reportFailure = (label: string) => (error: unknown) => reportBestEffortFailure(error, label, { organizationId: row.id })
    await Promise.all([
        noticeAppsPackStarted(supabase, row.id, guideUrlOf('')).catch(reportFailure('apps-pack-guide-email')),
        announceAppsPack({ organizationId: row.id, name: row.name, pack: meta.pack, interval: meta.interval, email, paid: true }).catch(reportFailure('apps-pack-announce')),
    ])
}

// The day a monthly pack's commitment ends: its first months are owed whatever happens.
function appsPackCommitmentEnd(subscription: Pick<Stripe.Subscription, 'billing_cycle_anchor'>): number {
    return Math.floor(addMonthsOnDay(new Date(subscription.billing_cycle_anchor * 1000), WHITE_LABEL_APPS_COMMITMENT_MONTHS).getTime() / 1000)
}

function endsBeforeCommitment(subscription: Stripe.Subscription): boolean {
    if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) return false
    const cancelAt = subscriptionCancelAtIso(subscription)
    return !!cancelAt && Date.parse(cancelAt) / 1000 < appsPackCommitmentEnd(subscription)
}

// A monthly pack cancelled from Stripe's portal before its commitment ends stops at that end instead,
// where the console shows it. The team ending one early deletes the subscription, which this never sees.
// Read again before writing: an event delivered late may carry a cancellation the agency took back since.
async function holdAppsPackCommitment(subscription: Stripe.Subscription, meta: AppsPackMetadata): Promise<Stripe.Subscription> {
    if (meta.interval !== 'monthly' || !endsBeforeCommitment(subscription)) return subscription
    const live = await stripe.subscriptions.retrieve(subscription.id)
    if (!endsBeforeCommitment(live)) return live
    return stripe.subscriptions.update(live.id, { cancel_at: appsPackCommitmentEnd(live), proration_behavior: 'none' })
}

// A renewal, a cancellation planned or its end: the organization holding that subscription follows it.
export async function applyAppsPackSubscription(subscription: Stripe.Subscription): Promise<void> {
    const meta = readAppsPackMetadata(subscription.metadata)
    if (!meta) return
    const held = await holdAppsPackCommitment(subscription, meta)
    const supabase = createServiceRoleClient()
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>(packColumnsOf(held, meta.pack)).eq('apps_pack_subscription_id', subscription.id)
    if (error) throw new Error(`Failed to follow the apps pack's subscription: ${error.message}`)
}

// The subscription is over: no pack any more. The steps done and the apps written stay, for a pack
// bought again.
export async function endAppsPackSubscription(subscription: Stripe.Subscription): Promise<void> {
    const supabase = createServiceRoleClient()
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>(NO_PACK).eq('apps_pack_subscription_id', subscription.id)
    if (error) throw new Error(`Failed to end the apps pack: ${error.message}`)
}

// An invoice of the pack's subscription, paid or declined, is the pack's alone: true once handled, so the
// steps of a workspace's plan never run on it.
export async function recordAppsPackInvoice(invoice: Stripe.Invoice): Promise<boolean> {
    const subscription = await subscriptionOfInvoice(invoice)
    if (!subscription || !isAppsPackSubscription(subscription)) return false
    await applyAppsPackSubscription(subscription)
    return true
}

// From the admin: what Rerun's team keeps up to date by hand.

export type OrganizationAppsAdmin = { pack: WhiteLabelAppsPack | null; periodEnd: string | null; cancelAt: string | null; subscriptionId: string | null; billing: string; steps: AppsSetupStep[]; apps: OrganizationApp[] }

export async function loadOrganizationAppsAdmin(supabase: Client, organizationId: string): Promise<OrganizationAppsAdmin> {
    const row = await readPack(supabase, organizationId)
    const pack = isAppsPack(row.apps_pack) ? row.apps_pack : null
    const apps = await readApps(supabase, organizationId)
    return { pack, periodEnd: row.apps_pack_period_end, cancelAt: row.apps_pack_cancel_at, subscriptionId: row.apps_pack_subscription_id, billing: row.billing, steps: appsSetupStepsOf(pack ?? 'pack', row.apps_setup), apps: appsOfPack(pack ?? 'pack', apps) }
}

// Turned on, changed or off by hand, for an agency billed by hand. A pack paid on Stripe follows its
// subscription alone.
export async function setAppsPack(supabase: Client, organizationId: string, pack: WhiteLabelAppsPack | null, periodEnd: string | null): Promise<void> {
    const row = await readPack(supabase, organizationId)
    if (row.apps_pack_subscription_id) throw new AppError('invalidRequest')
    const { error } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ apps_pack: pack, apps_pack_period_end: pack ? periodEnd : null })
        .eq('id', organizationId)
    if (error) throw new Error(`Failed to set the apps pack: ${error.message}`)
    forgetOrganizationBrands()
}

export async function setAppsSetupStep(supabase: Client, organizationId: string, step: AppsSetupStepId, done: boolean): Promise<void> {
    const row = await readPack(supabase, organizationId)
    const setup = doneSteps(row.apps_setup)
    if (done) setup[step] = new Date().toISOString()
    else delete setup[step]
    const { error } = await supabase.from('organizations').update<OrganizationUpdate>({ apps_setup: setup }).eq('id', organizationId)
    if (error) throw new Error(`Failed to tick a setup step: ${error.message}`)
}

export async function saveOrganizationApp(supabase: Client, organizationId: string, app: OrganizationApp): Promise<void> {
    const { error } = await supabase
        .from('organization_apps')
        .upsert<OrganizationAppInsert>({ organization_id: organizationId, platform: app.platform, status: app.status, version: app.version, url: app.url, updated_at: new Date().toISOString() }, { onConflict: 'organization_id,platform' })
    if (error) throw new Error(`Failed to save an app of an organization: ${error.message}`)
    // Its clients are offered its phone apps once they are published: the brand carries their links.
    forgetOrganizationBrands()
}
