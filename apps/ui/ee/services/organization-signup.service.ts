import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { currencyOf, isSelfServeWorkspaceCount, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, type Currency } from '@rerun/contracts'
import { isLocale } from '@rerun/i18n'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { isAppsPackSubscription } from '@/ee/lib/billing/apps-pack'
import { stopBilling } from '@/ee/lib/billing/stop-billing'
import { idOf, stripe } from '@/ee/lib/billing/stripe'
import { standingColumns, subscriptionColumns } from '@/ee/lib/billing/organization-seats'
import { ENDED_SUBSCRIPTION_STATUSES, isHeldByRerun, isUnpaidTrial, readOrganizationCheckoutMetadata, whiteLabelPriceId, type OrganizationCheckoutMetadata } from '@/ee/lib/billing/white-label'
import { recordTermsAccepted, TERMS_ACCEPTED_METADATA_KEY } from '@/ee/services/billing'
import { reportWhiteLabelTrialAdConversion } from '@/ee/services/billing-ad-conversions.service'
import { reportWhiteLabelTrial } from '@/ee/services/billing-analytics.service'
import { deliverFirstClient, discardSubscription, holdsSubscription, rememberRefusedTrial, startPlan, type FirstClient } from '@/ee/services/organization-activation.service'
import { noticeOrganizationTrialStarted } from '@/ee/services/organization-billing-notices.service'
import { resyncOrganizationItems } from '@/ee/services/organization-items.service'
import { addOwner, hasNoTeam, insertOrganization, requireStartingAccount } from '@/ee/services/organization-opening.service'
import { claimTrialCard, isRefusedTrial } from '@/ee/services/organization-trial-card.service'
import { resumeOrganization } from '@/ee/services/organization-workspaces.service'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectCount, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { announceNewOrganization } from '@rerun/cloud/organizations.server'

// What a complete white label Checkout does, by whichever comes first of the webhook and the agency's
// browser: it starts the plan of an organization already open (organization-activation.service), brings
// back one that ended, or opens one. That last kind is not sold anymore: its sessions live 24 hours, and
// Stripe may deliver one again for three days.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
type CheckoutStartUpdate = Database['public']['Tables']['organization_checkout_starts']['Update']

// A card that already had its trial is never reminded of one. Logged, not thrown: Stripe would deliver
// the event again for a reminder.
async function refusedTrial(supabase: Client, meta: OrganizationCheckoutMetadata): Promise<'trialUsed'> {
    if (meta.starts && meta.organizationId) {
        await rememberRefusedTrial(supabase, meta.organizationId)
        return 'trialUsed'
    }
    const { error } = await supabase.from('organization_checkout_starts').delete().eq('user_id', meta.userId)
    if (error) console.error('[organizations] the checkout of a refused trial is still recorded, its reminder may promise a trial', meta.userId, error)
    return 'trialUsed'
}

// The agency ticked the terms on the page: the time lands on the session, read back by the delivery.
export async function acceptOrganizationTerms(sessionId: string): Promise<void> {
    const account = await requireStartingAccount()
    const { session } = await retrieveOwnSession(sessionId, account.userId)
    if (session.status !== 'open') throw new AppError('checkoutClosed')
    await recordTermsAccepted(sessionId)
}

// The count moved beside a card already typed: the open session takes it, so nothing is typed twice.
export async function resizeOrganizationCheckout(sessionId: string, workspaces: number): Promise<void> {
    const account = await requireStartingAccount()
    if (!isSelfServeWorkspaceCount(workspaces)) throw new AppError('organizationWorkspaceCount', { min: WHITE_LABEL_MIN_WORKSPACES, max: WHITE_LABEL_SELF_SERVE_MAX })
    const { session, meta } = await retrieveOwnSession(sessionId, account.userId)
    if (session.status !== 'open' || !meta.starts || !meta.organizationId) throw new AppError('checkoutClosed')
    await stripe.checkout.sessions.update(sessionId, { line_items: [{ price: whiteLabelPriceId(), quantity: workspaces }], metadata: { workspaces: String(workspaces) } })
    const { error } = await createServiceRoleClient().from('organization_checkout_starts').update<CheckoutStartUpdate>({ workspaces }).eq('organization_id', meta.organizationId).eq('user_id', account.userId)
    if (error) console.error('[organizations] the workspaces of a client that waits were not kept', meta.organizationId, error)
}

// A session that is someone else's answers like one that does not exist.
async function retrieveOwnSession(sessionId: string, userId: string): Promise<{ session: Stripe.Checkout.Session; meta: OrganizationCheckoutMetadata }> {
    if (!sessionId.startsWith('cs_')) throw new AppError('organizationCheckoutNotFound')
    let session: Stripe.Checkout.Session
    try {
        session = await stripe.checkout.sessions.retrieve(sessionId)
    } catch (err) {
        if ((err as { code?: string }).code === 'resource_missing') throw new AppError('organizationCheckoutNotFound')
        throw err
    }
    const meta = readOrganizationCheckoutMetadata(session.metadata)
    if (!meta || meta.userId !== userId) throw new AppError('organizationCheckoutNotFound')
    return { session, meta }
}

const ORGANIZATION_BILLING_COLUMNS = ['id', 'slug', 'status', 'stripe_subscription_id'] as const

async function organizationOfSubscription(supabase: Client, subscriptionId: string) {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ORGANIZATION_BILLING_COLUMNS, { stripe_subscription_id: subscriptionId })
    if (error) throw new Error(error.message)
    return data
}

type Opened = { organizationId: string; created: boolean }

// The organization a complete Checkout opens, written once: a second delivery of the same session
// finds it by its subscription and stands down.
async function openPaidOrganization(supabase: Client, meta: OrganizationCheckoutMetadata, subscription: Stripe.Subscription, session: Stripe.Checkout.Session, acceptedAt: string): Promise<Opened | 'trialUsed'> {
    const existing = await organizationOfSubscription(supabase, subscription.id)
    if (existing) return { organizationId: existing.id, created: false }

    const card = await claimTrialCard(supabase, session, subscription)
    if (card === 'trialUsed') return 'trialUsed'

    const columns = {
        ...subscriptionColumns(subscription),
        billing: 'stripe',
        terms_version: meta.termsVersion,
        terms_accepted_at: acceptedAt,
        trial_card_fingerprint: card.fingerprint,
        color: meta.color,
        icon_url: meta.iconUrl,
    } satisfies OrganizationUpdate
    return insertOrganization(supabase, { name: meta.name, slug: meta.slug, ...columns }, async () => (await organizationOfSubscription(supabase, subscription.id))?.id ?? null)
}

// A subscription opened again for an organization whose last one ended: it takes the new one and its
// workspaces come back, unless Rerun's team is who suspended it. The subscription it replaces is
// cancelled with its open invoices: left `unpaid`, paying its last invoice would bill a second one. Its
// apps pack, a subscription of its own on the same customer, runs on.
async function renewOrganization(supabase: Client, meta: OrganizationCheckoutMetadata & { organizationId: string }, subscription: Stripe.Subscription, acceptedAt: string): Promise<Opened> {
    const { data: organization, error } = await selectMaybeSingle(
        supabase,
        'organizations',
        ['id', 'status', 'suspended_by', 'stripe_customer_id', 'stripe_subscription_id', 'trial_ends_at', 'trial_converted_at', 'ended_at', 'prorated_seats'] as const,
        { id: meta.organizationId },
    )
    if (error) throw new Error(error.message)
    if (!organization) throw new Error(`The organization ${meta.organizationId} renewed by ${subscription.id} is gone`)
    const done = { organizationId: organization.id, created: false }
    if (organization.stripe_subscription_id === subscription.id) return done
    if (!organization.ended_at) return discardSubscription(supabase, subscription, done)

    // A renewal is paid at Checkout: a trial that ended unpaid is paid now. Taken only while it is still
    // ended: of two renewals paid at once, one wins.
    const converted = isUnpaidTrial(organization) ? { trial_converted_at: new Date().toISOString() } : {}
    const { data: claimed, error: writeError } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ ...(organization.prorated_seats ? standingColumns(subscription) : subscriptionColumns(subscription)), billing: 'stripe', terms_version: meta.termsVersion, terms_accepted_at: acceptedAt, ended_at: null, deletion_notice_at: null, ...converted })
        .eq('id', organization.id)
        .not('ended_at', 'is', null)
        .select('id')
    if (writeError) throw new Error(writeError.message)
    if (!claimed?.length) {
        // The webhook and the browser delivered this same renewal together.
        if (await holdsSubscription(supabase, organization.id, subscription.id)) return done
        return discardSubscription(supabase, subscription, done)
    }
    const billingError = await stopBilling(organization.stripe_customer_id, { keep: kept => kept.id === subscription.id || isAppsPackSubscription(kept) })
    if (billingError) console.error('[organizations] the subscription a renewal replaces is still open at Stripe', { organizationId: organization.id, replacedBy: subscription.id, billingError })
    if (organization.status !== 'active' && !isHeldByRerun(organization)) await resumeOrganization(supabase, organization.id)
    // The Checkout carried the accounts it gave its workspaces: this only catches up what it missed.
    await resyncOrganizationItems(supabase, organization.id)
    return { organizationId: organization.id, created: false }
}

// `client`: the first client of a plan that just started, null for any other checkout.
export type DeliveredOrganization = { organizationId: string; ownerUserId: string; client: FirstClient | null }

// Paid, or nothing owed today because the trial runs.
function isSettled(session: Stripe.Checkout.Session): boolean {
    return session.status === 'complete' && (session.payment_status === 'paid' || session.payment_status === 'no_payment_required')
}

// `checkout.session.completed`, and the agency's browser back from Checkout. Only a paid session, or
// one that opened a trial, opens anything; a failure throws, so Stripe delivers the event again.
// `trialUsed`: the card already had a trial, the subscription was cancelled and nothing opened.
// `ended`: the subscription is over, the session opens nothing anymore.
export async function deliverOrganizationCheckout(session: Stripe.Checkout.Session): Promise<DeliveredOrganization | 'trialUsed' | 'ended' | null> {
    const meta = readOrganizationCheckoutMetadata(session.metadata)
    const subscriptionId = idOf(session.subscription)
    if (!meta || !subscriptionId || !isSettled(session)) return null

    const supabase = createServiceRoleClient()
    const subscription = await stripe.subscriptions.retrieve(subscriptionId)
    if (isRefusedTrial(subscription)) return refusedTrial(supabase, meta)
    // A session stays complete once its subscription is over.
    if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) return 'ended'
    if (session.payment_status === 'no_payment_required' && !subscription.trial_end) return null
    // Ticked on the page; a hosted Checkout (the renewal) took it with the session itself.
    const acceptedAt = session.metadata?.[TERMS_ACCEPTED_METADATA_KEY] ?? new Date((session.created ?? Date.now() / 1000) * 1000).toISOString()
    const opened = await settle(supabase, meta, subscription, session, acceptedAt)
    if (opened === 'trialUsed') return refusedTrial(supabase, meta)

    // The account that paid owns what it opened. Delivered again, it only puts back an owner lost to a
    // failure halfway, while nobody is on the team yet: after that, the team is its owners' to run. A
    // renewal is bought by an owner already, and leaves the team as it is.
    const takesOwner = !meta.organizationId && (opened.created || (await hasNoTeam(supabase, opened.organizationId)))
    const owned = meta.starts || (takesOwner && (await addOwner(supabase, opened.organizationId, meta.userId)))
    const client = meta.starts ? await deliverFirstClient(supabase, opened.organizationId, meta.userId, session.id) : null
    if (opened.created) {
        if (!owned) console.error('[organizations] a paid organization has no owner: the account that paid is gone', { organizationId: opened.organizationId, session: session.id })
        const trialEndsAt = subscription.status === 'trialing' && subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null
        await afterOpening(supabase, { organizationId: opened.organizationId, meta, session, owned, trial: trialEndsAt ? { trialEndsAt, currency: currencyOf(subscription.currency) } : null, client })
        if (trialEndsAt) {
            await reportWhiteLabelTrial('white_label_trial_started', opened.organizationId, subscription)
            await reportWhiteLabelTrialAdConversion(subscription)
        }
    }
    return { organizationId: opened.organizationId, ownerUserId: meta.userId, client }
}

async function settle(supabase: Client, meta: OrganizationCheckoutMetadata, subscription: Stripe.Subscription, session: Stripe.Checkout.Session, acceptedAt: string): Promise<Opened | 'trialUsed'> {
    if (!meta.organizationId) return openPaidOrganization(supabase, meta, subscription, session, acceptedAt)
    const known = { ...meta, organizationId: meta.organizationId }
    return meta.starts ? startPlan(supabase, known, subscription, session, acceptedAt) : renewOrganization(supabase, known, subscription, acceptedAt)
}

type OpenedTrial = { trialEndsAt: string; currency: Currency }

type Opening = { organizationId: string; meta: OrganizationCheckoutMetadata; session: Stripe.Checkout.Session; owned: boolean; trial: OpenedTrial | null; client: FirstClient | null }

// Neither may undo an organization already paid for: each is logged and left behind. A plan that opened
// on its free trial (`trial`) sends the receipt of that trial; a month already paid has Stripe's.
async function afterOpening(supabase: Client, { organizationId, meta, session, owned, trial, client }: Opening): Promise<void> {
    const locale = isLocale(meta.locale) ? meta.locale : undefined
    const made = client?.state === 'created' ? client : null
    const { data: organization } = await selectMaybeSingle(supabase, 'organizations', ['slug'] as const, { id: organizationId })
    await Promise.allSettled([
        announceNewOrganization({ organizationId, name: meta.name, slug: organization?.slug ?? meta.slug, workspaces: meta.workspaces, email: session.customer_details?.email ?? null, ownerMissing: !owned, trial: !!trial }).catch(err =>
            console.error('[organizations] the team was not told of a new organization', organizationId, err),
        ),
        owned && trial
            ? noticeOrganizationTrialStarted(supabase, organizationId, { workspaces: meta.workspaces, ...trial }, made, locale).catch(err => console.error('[organizations] the receipt of a trial did not leave', organizationId, err))
            : null,
    ])
}

export type CheckoutReturn = { state: 'ready'; client: Exclude<FirstClient, { state: 'pending' }> | null } | { state: 'pending' } | { state: 'canceled'; workspaces: number | null } | { state: 'trialUsed'; workspaces: number }

// The page Checkout sends the agency back to. A session that is someone else's answers like one that
// does not exist.
export async function readOrganizationCheckout(sessionId: string): Promise<CheckoutReturn> {
    const account = await requireStartingAccount()
    const { session, meta } = await retrieveOwnSession(sessionId, account.userId)

    // Stripe sends the agency here once a payment that left the page is over: still open, it was not paid.
    if (session.status === 'expired' || session.status === 'open') return { state: 'canceled', workspaces: meta.workspaces }
    if (!isSettled(session)) return { state: 'pending' }
    const delivered = await deliverOrganizationCheckout(session).catch(err => {
        console.error('[organizations] the return from Checkout could not open the organization, the webhook will', sessionId, err)
        return null
    })
    if (delivered === 'trialUsed') return { state: 'trialUsed', workspaces: meta.workspaces }
    // A page opened again long after: the console, for an account still on a team; nothing else waits.
    if (delivered === 'ended') return (await isOnATeam(account.userId)) ? { state: 'ready', client: null } : { state: 'canceled', workspaces: meta.workspaces }
    if (!delivered || delivered.client?.state === 'pending') return { state: 'pending' }
    return { state: 'ready', client: delivered.client }
}

async function isOnATeam(userId: string): Promise<boolean> {
    const { data, error } = await selectCount(createServiceRoleClient(), 'organization_members', { user_id: userId })
    if (error || data === null) throw new Error(error?.message ?? 'Could not count the teams')
    return data > 0
}
