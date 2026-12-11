import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PLAN_PRICES_CENTS, reportBestEffortFailure } from '@rerun/contracts'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { addonForPriceId, priceIdForAddon, stripe } from '@/ee/lib/billing/stripe'
import { PRO_APP_ITEM_KIND } from '@/ee/lib/billing/white-label'
import { targetAppStatus } from '@/lib/apps/status'
import { APP_ADDON_KEYS, ORGANIZATION_APP_SLUGS, SLOT_HOLDING_STATUSES, type OrganizationAppSlug } from '@/lib/apps/types'
import { AppError } from '@/lib/i18n/action-error'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

import { requireOrganizationWorkspace, type OrganizationContext } from './organization-context.service'

// The WhatsApp Pro, LinkedIn Pro and Slack Pro places an organization gives each of its workspaces, from the
// workspace's page of its console. The workspace connects up to what it was given
// (`workspace_apps.slots`, read by readSlotState); the organization pays for what it gives, one item
// per app on its white label subscription whose quantity is the sum over its running workspaces. An
// organization billed by hand writes nothing to Stripe: its team invoices the accounts with the rest.

type Client = SupabaseClient<Database>
type WorkspaceAppInsert = Database['public']['Tables']['workspace_apps']['Insert']
type WorkspaceAppUpdate = Database['public']['Tables']['workspace_apps']['Update']

export type ProAppSlots = Record<OrganizationAppSlug, number>

export type WorkspaceProAppLine = { slug: OrganizationAppSlug; slots: number; accounts: number; slotCents: number }

export type WorkspaceProAppsView = { apps: WorkspaceProAppLine[]; manual: boolean }

// The price of one place a month, the same as for the slots a plan sells.
function slotCentsOf(slug: OrganizationAppSlug): number {
    return PLAN_PRICES_CENTS.monthly[APP_ADDON_KEYS[slug]]
}

const NO_SLOTS = Object.fromEntries(ORGANIZATION_APP_SLUGS.map(slug => [slug, 0])) as ProAppSlots

function sumByApp<Row extends { app_slug: string }>(rows: Row[], amount: (row: Row) => number): ProAppSlots {
    const sums = { ...NO_SLOTS }
    for (const row of rows) {
        const slug = ORGANIZATION_APP_SLUGS.find(candidate => candidate === row.app_slug)
        if (slug) sums[slug] += amount(row)
    }
    return sums
}

async function slotsOf(supabase: Client, workspaceIds: number[]): Promise<ProAppSlots> {
    if (workspaceIds.length === 0) return { ...NO_SLOTS }
    const { data, error } = await selectMany(supabase, 'workspace_apps', ['app_slug', 'slots'] as const, { workspace_id: workspaceIds, app_slug: [...ORGANIZATION_APP_SLUGS] })
    if (error) throw new Error(error.message)
    return sumByApp(data ?? [], row => row.slots)
}

// The accounts that hold a place: the floor of what the workspace may be given.
async function accountsOf(supabase: Client, workspaceId: number): Promise<ProAppSlots> {
    const { data, error } = await selectMany(supabase, 'app_connections', ['app_slug'] as const, { workspace_id: workspaceId, app_slug: [...ORGANIZATION_APP_SLUGS], status: [...SLOT_HOLDING_STATUSES] })
    if (error) throw new Error(error.message)
    return sumByApp(data ?? [], () => 1)
}

// The workspaces it pays accounts for: the archived and deleted ones hold no machine to use them.
async function runningWorkspaceIds(supabase: Client, organizationId: string): Promise<number[]> {
    const { data, error } = await selectMany(supabase, 'workspaces', ['id'] as const, { organization_id: organizationId, organization_archived_at: { isNull: true } })
    if (error) throw new Error(error.message)
    return (data ?? []).map(row => row.id)
}

export async function loadWorkspaceProApps(ctx: OrganizationContext, workspaceId: number): Promise<WorkspaceProAppsView> {
    await requireOrganizationWorkspace(ctx, workspaceId)
    const [slots, accounts] = await Promise.all([slotsOf(ctx.supabase, [workspaceId]), accountsOf(ctx.supabase, workspaceId)])
    return {
        apps: ORGANIZATION_APP_SLUGS.map(slug => ({ slug, slots: slots[slug], accounts: accounts[slug], slotCents: slotCentsOf(slug) })),
        manual: ctx.organization.billing !== 'stripe',
    }
}

// What the organization gave over its running workspaces: the quantity of each app item it pays for.
export async function proAppSlotsOf(supabase: Client, organizationId: string): Promise<ProAppSlots> {
    return slotsOf(supabase, await runningWorkspaceIds(supabase, organizationId))
}

// What the organization pays a month for the accounts it gave, for its Billing page.
export async function proAppsMonthlyCents(supabase: Client, organizationId: string): Promise<number> {
    const slots = await proAppSlotsOf(supabase, organizationId)
    return ORGANIZATION_APP_SLUGS.reduce((sum, slug) => sum + slots[slug] * slotCentsOf(slug), 0)
}

function appItemOf(subscription: Stripe.Subscription, slug: OrganizationAppSlug): Stripe.SubscriptionItem | undefined {
    return subscription.items.data.find(item => addonForPriceId(item.price?.id) === APP_ADDON_KEYS[slug])
}

function itemChange(subscription: Stripe.Subscription, slug: OrganizationAppSlug, quantity: number): Stripe.SubscriptionUpdateParams.Item {
    const item = appItemOf(subscription, slug)
    if (!item) return { price: priceIdForAddon(APP_ADDON_KEYS[slug]), quantity, metadata: { kind: PRO_APP_ITEM_KIND } }
    return quantity === 0 ? { id: item.id, deleted: true } : { id: item.id, quantity }
}

// Every app item brought to `quantities`. `charge`: a raise is billed now, prorated, and refused rather
// than left unpaid when the card declines, like a slot bought from a plan; otherwise the change lands on
// the next invoice. A cut is never credited, so it goes in a call of its own when a raise is charged.
async function setAppItems(subscription: Stripe.Subscription, quantities: ProAppSlots, { charge, idempotencyKey }: { charge: boolean; idempotencyKey?: string }): Promise<void> {
    const raises: Stripe.SubscriptionUpdateParams.Item[] = []
    const cuts: Stripe.SubscriptionUpdateParams.Item[] = []
    for (const slug of ORGANIZATION_APP_SLUGS) {
        const current = appItemOf(subscription, slug)?.quantity ?? 0
        if (quantities[slug] > current) raises.push(itemChange(subscription, slug, quantities[slug]))
        else if (quantities[slug] < current) cuts.push(itemChange(subscription, slug, quantities[slug]))
    }
    const key = (step: string) => (idempotencyKey ? { idempotencyKey: `${idempotencyKey}-${step}` } : undefined)
    if (!charge || raises.length === 0) {
        const items = [...cuts, ...raises]
        if (items.length > 0) await stripe.subscriptions.update(subscription.id, { items, proration_behavior: 'none' }, key('set'))
        return
    }
    try {
        await stripe.subscriptions.update(subscription.id, { items: raises, proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete' }, key('raise'))
    } catch (err) {
        if ((err as { type?: string } | null)?.type === 'StripeCardError') throw new AppError('chargeRefused')
        throw err
    }
    if (cuts.length > 0) await stripe.subscriptions.update(subscription.id, { items: cuts, proration_behavior: 'none' }, key('cut'))
}

async function organizationSubscription(supabase: Client, organizationId: string): Promise<Stripe.Subscription | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['billing', 'stripe_subscription_id'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    if (data?.billing !== 'stripe') return null
    if (!data.stripe_subscription_id) throw new AppError('organizationSubscriptionMissing')
    return stripe.subscriptions.retrieve(data.stripe_subscription_id)
}

// A row that exists keeps its status, which follows the machine; a new one takes the workspace's.
async function writeSlots(supabase: Client, workspaceId: number, slots: ProAppSlots): Promise<void> {
    const [{ data: existing, error: appsError }, { data: workspace, error: workspaceError }] = await Promise.all([
        selectMany(supabase, 'workspace_apps', ['app_slug'] as const, { workspace_id: workspaceId, app_slug: [...ORGANIZATION_APP_SLUGS] }),
        selectMaybeSingle(supabase, 'workspaces', ['boxes_archived_at', 'boxes_deleted_at'] as const, { id: workspaceId }),
    ])
    if (appsError || workspaceError) throw new Error((appsError ?? workspaceError)?.message)
    const now = new Date().toISOString()
    for (const slug of ORGANIZATION_APP_SLUGS) {
        const { error } = existing?.some(row => row.app_slug === slug)
            ? await supabase.from('workspace_apps').update<WorkspaceAppUpdate>({ slots: slots[slug], updated_at: now }).eq('workspace_id', workspaceId).eq('app_slug', slug)
            : await supabase.from('workspace_apps').insert<WorkspaceAppInsert>({ workspace_id: workspaceId, app_slug: slug, slots: slots[slug], status: workspace ? targetAppStatus(workspace) : 'active' })
        if (error) throw new Error(error.message)
    }
}

// A workspace that joins an organization: the slots it bought on a plan of its own are not accounts
// the organization gave it, and would be billed to it.
export async function clearGivenSlots(supabase: Client, workspaceId: number): Promise<void> {
    const { error } = await supabase
        .from('workspace_apps')
        .update<WorkspaceAppUpdate>({ slots: 0, updated_at: new Date().toISOString() })
        .eq('workspace_id', workspaceId)
        .in('app_slug', [...ORGANIZATION_APP_SLUGS])
    if (error) throw new Error(error.message)
}

// Stripe first: a card that declines leaves the workspace with what it had. A write that fails after it
// is caught up by the next save, which counts again from the rows.
export async function saveWorkspaceProApps(ctx: OrganizationContext, workspaceId: number, slots: ProAppSlots, requestId: string): Promise<WorkspaceProAppsView> {
    if (ctx.organization.status !== 'active') throw new AppError('organizationSuspended')
    const workspace = await requireOrganizationWorkspace(ctx, workspaceId)
    if (workspace.organization_archived_at) throw new AppError('workspaceArchived')
    const accounts = await accountsOf(ctx.supabase, workspaceId)
    if (ORGANIZATION_APP_SLUGS.some(slug => slots[slug] < accounts[slug])) throw new AppError('proAppsBelowAccounts')

    const subscription = await organizationSubscription(ctx.supabase, ctx.organization.id)
    if (subscription) {
        // A raise waiting on the bank, or a card that failed: the next change waits for it to settle.
        if (subscription.status !== 'active' || subscription.pending_update) throw new AppError('organizationSubscriptionNotActive')
        const others = (await runningWorkspaceIds(ctx.supabase, ctx.organization.id)).filter(id => id !== workspaceId)
        const othersSlots = await slotsOf(ctx.supabase, others)
        const quantities = Object.fromEntries(ORGANIZATION_APP_SLUGS.map(slug => [slug, othersSlots[slug] + slots[slug]])) as ProAppSlots
        await setAppItems(subscription, quantities, { charge: true, idempotencyKey: `pro-apps-${requestId}` })
    }
    await writeSlots(ctx.supabase, workspaceId, slots)
    return loadWorkspaceProApps(ctx, workspaceId)
}

// After a workspace is archived, restored or deleted: what the organization pays follows the workspaces
// that run. Never charged at once: a restore never fails on a card, the next invoice carries it. A
// failure here is logged, never in the way of what the caller did, and the next save puts it right.
export async function resyncOrganizationAppItems(supabase: Client, organizationId: string): Promise<void> {
    try {
        const subscription = await organizationSubscription(supabase, organizationId)
        if (!subscription || subscription.status !== 'active') return
        await setAppItems(subscription, await slotsOf(supabase, await runningWorkspaceIds(supabase, organizationId)), { charge: false })
    } catch (err) {
        reportBestEffortFailure(err, 'organizations.pro-app-items', { organizationId })
    }
}
