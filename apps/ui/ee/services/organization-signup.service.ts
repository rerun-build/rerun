import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isSelfServeWorkspaceCount, normalizeHex, TRIAL_DAYS, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, WHITE_LABEL_TRIAL_WORKSPACES, whiteLabelMonthlyCents } from '@rerun/contracts'
import { isLocale, type Locale } from '@rerun/i18n'
import type Stripe from 'stripe'

import { UnauthenticatedError } from '@/app/api/_auth/errors'
import type { Database } from '@/app/api/database.types'
import { checkoutConversion } from '@/ee/lib/billing/ad-conversions'
import { isAppsPackSubscription } from '@/ee/lib/billing/apps-pack'
import { attributionMetadata } from '@/ee/lib/billing/attribution'
import { WHITE_LABEL_TERMS_VERSION } from '@/ee/lib/billing/consent'
import { stopBilling } from '@/ee/lib/billing/stop-billing'
import { idOf, stripe } from '@/ee/lib/billing/stripe'
import { subscriptionCancelAtIso, subscriptionPeriodEndIso } from '@/ee/lib/billing/marketplace'
import { ENDED_SUBSCRIPTION_STATUSES, isHeldByRerun, isUnpaidTrial, organizationCheckoutMetadata, readOrganizationCheckoutMetadata, seatsOfSubscription, whiteLabelPriceId, type OrganizationCheckoutMetadata } from '@/ee/lib/billing/white-label'
import { START_DONE_PATH } from '@/ee/lib/organizations/console-routes'
import { isOrganizationName, ORGANIZATION_NAME_MAX } from '@/ee/lib/organizations/names'
import { slugProblem, suggestSlug } from '@/ee/lib/organizations/slugs'
import { checkoutPaymentMethodId, recordTermsAccepted, TERMS_ACCEPTED_METADATA_KEY } from '@/ee/services/billing'
import { reportWhiteLabelTrialAdConversion } from '@/ee/services/billing-ad-conversions.service'
import { reportWhiteLabelTrial } from '@/ee/services/billing-analytics.service'
import { noticeOrganizationTrialStarted, welcomeOrganization } from '@/ee/services/organization-billing-notices.service'
import { resyncOrganizationItems } from '@/ee/services/organization-items.service'
import { hostIcon } from '@/ee/services/organization-settings.service'
import { resumeOrganization } from '@/ee/services/organization-workspaces.service'
import { getAppOrigin } from '@/lib/app-origin'
import { realEmail } from '@/lib/auth/placeholder-email'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { randomUuid } from '@/lib/random-uuid'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { getSessionIdentity } from '@/supabase/session/getServerSession'
import { selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { ORGANIZATIONS_ENABLED } from '@rerun/cloud/organizations'
import { announceNewOrganization } from '@rerun/cloud/organizations.server'

// An agency opens its organization alone: an account first, then a name and how many client
// workspaces, then its icon and colour, then Stripe; its address comes from its name. A new
// organization starts on a free trial of TRIAL_DAYS with one workspace, its card taken by Checkout;
// the workspaces it chose are billed at the end of the trial.
// The organization is only written once Checkout is complete, by whichever comes first of the webhook
// and the agency's browser back from Checkout.

type Client = SupabaseClient<Database>
type OrganizationInsert = Database['public']['Tables']['organizations']['Insert']
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
type MemberInsert = Database['public']['Tables']['organization_members']['Insert']
type CheckoutStartInsert = Database['public']['Tables']['organization_checkout_starts']['Insert']

const UNIQUE_VIOLATION = '23505'
// A slug another organization already has gets `-2`, `-3`... Far more than ever needed.
const SLUG_ATTEMPTS = 20
const MAX_SLUG_LENGTH = 40

export type StartingAccount = { userId: string; email: string | null }

// Signed in for real: an anonymous visitor would pay for an organization nobody could open again.
export async function requireStartingAccount(): Promise<StartingAccount> {
    if (!ORGANIZATIONS_ENABLED) throw new UnauthenticatedError()
    const identity = await getSessionIdentity()
    if (!identity || identity.is_anonymous) throw new UnauthenticatedError()
    return { userId: identity.id, email: realEmail(identity.email) }
}

export type OwnedOrganization = { id: string; name: string; status: string; billing: string }

// The organization this account already owns, the oldest: the form sends it to its console instead.
export async function ownedOrganization(supabase: Client, userId: string): Promise<OwnedOrganization | null> {
    const { data: memberships, error } = await selectMany(supabase, 'organization_members', ['organization_id'] as const, { user_id: userId, role: 'owner' }, { column: 'created_at' }, 1)
    if (error) throw new Error(error.message)
    const organizationId = memberships?.[0]?.organization_id
    if (!organizationId) return null
    const { data, error: unread } = await selectMaybeSingle(supabase, 'organizations', ['id', 'name', 'status', 'billing'] as const, { id: organizationId })
    if (unread) throw new Error(unread.message)
    return data
}

// The address the name gives, as it is: the delivery makes it free with `-2`, `-3`... A name that gives
// none (a brand's, a word of ours, too short, another alphabet) gets `org-` and a few random characters.
const addressOfName = (name: string) => suggestSlug(name) || `org-${randomUuid().slice(0, 6)}`

// `trial: false` for an account whose card already had its trial: it subscribes with the first month paid.
// `color` and `icon`: the look it gave its app before paying, none when it skipped them.
export type OrganizationStart = { name: string; workspaces: number; trial: boolean; color: string | null; icon: File | null }

function assertStart({ name, workspaces }: Pick<OrganizationStart, 'name' | 'workspaces'>): void {
    if (!isOrganizationName(name)) throw new AppError('organizationNameInvalid', { max: ORGANIZATION_NAME_MAX })
    if (!isSelfServeWorkspaceCount(workspaces)) throw new AppError('organizationWorkspaceCount', { min: WHITE_LABEL_MIN_WORKSPACES, max: WHITE_LABEL_SELF_SERVE_MAX })
}

export type OrganizationCheckoutSession = { clientSecret: string; sessionId: string; adConversion: ReturnType<typeof checkoutConversion> }

// The Checkout of a new organization, with its free trial unless the agency asked for none. Refused to
// an account that already owns one: its console is where it grows. The renewal of an ended organization
// never has a trial.
//
// The icon is hosted now, under the account: the organization does not exist yet, and a card that leaves
// the page to authenticate comes back without the file.
//
// Rendered by the sign-up page itself (`ui_mode: 'elements'`), like the plan: Stripe's own page names
// its button for a binding order even when nothing is due. The terms are the page's own checkbox,
// recorded on the session by acceptOrganizationTerms, because this mode refuses `custom_text`.
export async function createOrganizationCheckout(start: OrganizationStart): Promise<OrganizationCheckoutSession> {
    const account = await requireStartingAccount()
    const input = { name: start.name.trim(), workspaces: start.workspaces }
    assertStart(input)

    const supabase = createServiceRoleClient()
    if (await ownedOrganization(supabase, account.userId)) throw new AppError('organizationAlreadyOwned')
    const slug = addressOfName(input.name)
    const iconUrl = start.icon ? await hostIcon(supabase, `start/${account.userId}`, start.icon) : null

    const locale = await requestLocale()
    const metadata = {
        ...organizationCheckoutMetadata({ userId: account.userId, ...input, slug, termsVersion: WHITE_LABEL_TERMS_VERSION, locale, organizationId: null, color: normalizeHex(start.color), iconUrl }),
        ...(await sourceOfAccount(supabase, account.userId)),
    }
    const origin = await getAppOrigin()
    const checkout = await stripe.checkout.sessions.create({
        mode: 'subscription',
        ...(account.email ? { customer_email: account.email } : {}),
        client_reference_id: account.userId,
        line_items: [{ price: whiteLabelPriceId(), quantity: input.workspaces }],
        // Card only, taken even for the trial: a delayed method never pays the first invoice in time.
        payment_method_types: ['card'],
        payment_method_collection: 'always',
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        subscription_data: { metadata, description: `Rerun White Label: ${input.name}`, ...(start.trial ? { trial_period_days: TRIAL_DAYS } : {}) },
        metadata,
        ui_mode: 'elements',
        // Only reached by a card that leaves the page to authenticate; the page goes there itself otherwise.
        // {CHECKOUT_SESSION_ID} is a Stripe literal, not a template hole to interpolate.
        return_url: `${origin}${START_DONE_PATH}?session_id={CHECKOUT_SESSION_ID}`,
    })
    if (!checkout.client_secret) throw new Error('Stripe did not return a checkout secret')
    if (start.trial) await recordCheckoutStart(supabase, account.userId, input)
    return { clientSecret: checkout.client_secret, sessionId: checkout.id, adConversion: checkoutConversion(checkout.id, whiteLabelMonthlyCents(input.workspaces), [whiteLabelPriceId()]) }
}

// How the agency reached Rerun, so its subscription carries a source in Stripe like the plan's. It is kept
// on the workspace its account was born with, the first it joined: the one it has open may be somebody
// else's. Never in the way of the payment.
async function sourceOfAccount(supabase: Client, userId: string): Promise<Record<string, string>> {
    const { data: joined, error: joinedError } = await selectMany(supabase, 'workspace_members', ['workspace_id'] as const, { user_id: userId, organization_staff: false }, { column: 'created_at' }, 1)
    if (joinedError) console.error('[organizations] the source of an account could not be read', userId, joinedError)
    const first = joined?.[0]
    if (!first) return {}
    const { data: workspace, error } = await selectMaybeSingle(supabase, 'workspaces', ['attribution'] as const, { id: first.workspace_id })
    if (error) console.error('[organizations] the source of an account could not be read', userId, error)
    return attributionMetadata(workspace?.attribution)
}

// What the reminders of an unpaid checkout read (ee/lib/lifecycle, `organization_checkout_*`). Only a
// checkout with its trial: both reminders promise one. Never in the way of the payment: without the row,
// the agency only misses its reminder.
async function recordCheckoutStart(supabase: Client, userId: string, input: Pick<OrganizationStart, 'name' | 'workspaces'>): Promise<void> {
    const { error } = await supabase
        .from('organization_checkout_starts')
        .upsert<CheckoutStartInsert>({ user_id: userId, name: input.name, workspaces: input.workspaces, started_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) console.error('[organizations] the start of a checkout was not recorded, its reminders will not go', userId, error)
}

// A card that already had its trial is never reminded of one. Logged, not thrown: Stripe would deliver
// the event again for a reminder.
async function refusedTrial(supabase: Client, userId: string): Promise<'trialUsed'> {
    const { error } = await supabase.from('organization_checkout_starts').delete().eq('user_id', userId)
    if (error) console.error('[organizations] the checkout of a refused trial is still recorded, its reminder may promise a trial', userId, error)
    return 'trialUsed'
}

// The agency ticked the terms on the page: the time lands on the session, read back by the delivery.
export async function acceptOrganizationTerms(sessionId: string): Promise<void> {
    const account = await requireStartingAccount()
    const { session } = await retrieveOwnSession(sessionId, account.userId)
    if (session.status !== 'open') throw new AppError('checkoutClosed')
    await recordTermsAccepted(sessionId)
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

function slugCandidate(slug: string, attempt: number): string {
    if (attempt === 0) return slug
    const suffix = `-${attempt + 1}`
    return `${slug.slice(0, MAX_SLUG_LENGTH - suffix.length).replace(/(?<!-)-+$/, '')}${suffix}`
}

// While its trial runs, an organization holds one workspace whatever it chose: the rest opens when
// Stripe bills them. The date its trial ends is kept once the trial is over, never cleared: it is what
// says the organization had its trial.
export function subscriptionColumns(subscription: Stripe.Subscription): Pick<OrganizationUpdate, 'stripe_customer_id' | 'stripe_subscription_id' | 'subscription_status' | 'current_period_end' | 'cancel_at' | 'max_workspaces' | 'trial_ends_at'> {
    const seats = seatsOfSubscription(subscription)
    return {
        stripe_customer_id: idOf(subscription.customer),
        stripe_subscription_id: subscription.id,
        subscription_status: subscription.status,
        current_period_end: subscriptionPeriodEndIso(subscription),
        cancel_at: subscriptionCancelAtIso(subscription),
        max_workspaces: subscription.status === 'trialing' ? Math.min(seats, WHITE_LABEL_TRIAL_WORKSPACES) : seats,
        ...(subscription.trial_end ? { trial_ends_at: new Date(subscription.trial_end * 1000).toISOString() } : {}),
    }
}

type Opened = { organizationId: string; created: boolean }

// What a trial refused for its card is cancelled with, so a second delivery of the session knows it.
const TRIAL_CARD_REUSED = 'organization_trial_card_reused'

function isRefusedTrial(subscription: Stripe.Subscription): boolean {
    return subscription.status === 'canceled' && subscription.cancellation_details?.comment === TRIAL_CARD_REUSED
}

// The card the trial was opened with. Never in the way of the organization: a card Stripe does not
// describe opens its trial, like a plan's (trial-card.service).
async function trialCardFingerprint(session: Stripe.Checkout.Session, subscription: Stripe.Subscription): Promise<string | null> {
    try {
        const paymentMethodId = await checkoutPaymentMethodId(session, subscription)
        if (!paymentMethodId) return null
        return (await stripe.paymentMethods.retrieve(paymentMethodId)).card?.fingerprint ?? null
    } catch (err) {
        console.error('[organizations] the card of a trial could not be read, its trial goes through', subscription.id, err)
        return null
    }
}

// Another organization's: the webhook and the agency's browser deliver one session at once, and the
// organization the other delivery just opened for this subscription is not a second trial.
async function cardHadTrial(supabase: Client, fingerprint: string, subscriptionId: string): Promise<boolean> {
    const { data, error } = await selectMany(supabase, 'organizations', ['id'] as const, { trial_card_fingerprint: fingerprint, stripe_subscription_id: { neq: subscriptionId } }, undefined, 1)
    if (error) throw new Error(error.message)
    return (data?.length ?? 0) > 0
}

// One trial per card: the subscription of a second one is cancelled before its end, so nothing is
// charged, and no organization opens. The agency is offered to subscribe with the first month paid.
async function refuseTrial(subscription: Stripe.Subscription): Promise<void> {
    await stripe.subscriptions.cancel(subscription.id, { cancellation_details: { comment: TRIAL_CARD_REUSED } }, { idempotencyKey: `org-trial-card-block:${subscription.id}` })
}

// The organization a complete Checkout opens, written once: a second delivery of the same session
// finds it by its subscription and stands down.
async function openOrganization(supabase: Client, meta: OrganizationCheckoutMetadata, subscription: Stripe.Subscription, session: Stripe.Checkout.Session, acceptedAt: string): Promise<Opened | 'trialUsed'> {
    const existing = await organizationOfSubscription(supabase, subscription.id)
    if (existing) return { organizationId: existing.id, created: false }

    const fingerprint = subscription.status === 'trialing' ? await trialCardFingerprint(session, subscription) : null
    if (fingerprint && (await cardHadTrial(supabase, fingerprint, subscription.id))) {
        await refuseTrial(subscription)
        return 'trialUsed'
    }

    const columns = {
        ...subscriptionColumns(subscription),
        billing: 'stripe',
        terms_version: meta.termsVersion,
        terms_accepted_at: acceptedAt,
        trial_card_fingerprint: fingerprint,
        color: meta.color,
        icon_url: meta.iconUrl,
    } satisfies OrganizationUpdate
    for (let attempt = 0; attempt < SLUG_ATTEMPTS; attempt++) {
        const slug = slugCandidate(meta.slug, attempt)
        if (slugProblem(slug)) continue
        const { data, error } = await supabase
            .from('organizations')
            .insert<OrganizationInsert>({ name: meta.name, slug, ...columns })
            .select('id')
            .single()
        if (data) return { organizationId: data.id, created: true }
        if (error?.code !== UNIQUE_VIOLATION) throw new Error(error?.message ?? 'The organization was not written')
        const raced = await organizationOfSubscription(supabase, subscription.id)
        if (raced) return { organizationId: raced.id, created: false }
    }
    throw new Error(`No free address left for the organization of ${subscription.id}`)
}

async function addOwner(supabase: Client, organizationId: string, userId: string): Promise<boolean> {
    const { data: account } = await selectMaybeSingle(supabase, 'users', ['id'] as const, { id: userId, deleted_at: { isNull: true } })
    if (!account) return false
    const { error } = await supabase.from('organization_members').upsert<MemberInsert>({ organization_id: organizationId, user_id: userId, role: 'owner' }, { onConflict: 'organization_id,user_id', ignoreDuplicates: true })
    if (error) throw new Error(error.message)
    return true
}

async function hasNoTeam(supabase: Client, organizationId: string): Promise<boolean> {
    const { data, error } = await selectCount(supabase, 'organization_members', { organization_id: organizationId })
    if (error || data === null) throw new Error(error?.message ?? 'Could not count the team')
    return data === 0
}

// A subscription opened again for an organization whose last one ended: it takes the new one and its
// workspaces come back, unless Rerun's team is who suspended it. The subscription it replaces is
// cancelled with its open invoices: left `unpaid`, paying its last invoice would bill a second one. Its
// apps pack, a subscription of its own on the same customer, runs on.
async function renewOrganization(supabase: Client, meta: OrganizationCheckoutMetadata & { organizationId: string }, subscription: Stripe.Subscription, acceptedAt: string): Promise<Opened> {
    const { data: organization, error } = await selectMaybeSingle(
        supabase,
        'organizations',
        ['id', 'status', 'suspended_by', 'stripe_customer_id', 'stripe_subscription_id', 'trial_ends_at', 'trial_converted_at', 'ended_at'] as const,
        { id: meta.organizationId },
    )
    if (error) throw new Error(error.message)
    if (!organization) throw new Error(`The organization ${meta.organizationId} renewed by ${subscription.id} is gone`)
    const done = { organizationId: organization.id, created: false }
    if (organization.stripe_subscription_id === subscription.id) return done
    if (!organization.ended_at) return discardRenewal(subscription, done)

    // A renewal is paid at Checkout: a trial that ended unpaid is paid now. Taken only while it is still
    // ended: of two renewals paid at once, one wins.
    const converted = isUnpaidTrial(organization) ? { trial_converted_at: new Date().toISOString() } : {}
    const { data: claimed, error: writeError } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ ...subscriptionColumns(subscription), billing: 'stripe', terms_version: meta.termsVersion, terms_accepted_at: acceptedAt, ended_at: null, deletion_notice_at: null, ...converted })
        .eq('id', organization.id)
        .not('ended_at', 'is', null)
        .select('id')
    if (writeError) throw new Error(writeError.message)
    if (!claimed?.length) {
        const { data: now, error: readError } = await selectMaybeSingle(supabase, 'organizations', ['stripe_subscription_id'] as const, { id: organization.id })
        if (readError) throw new Error(readError.message)
        // The webhook and the browser delivered this same renewal together.
        if (now?.stripe_subscription_id === subscription.id) return done
        return discardRenewal(subscription, done)
    }
    const billingError = await stopBilling(organization.stripe_customer_id, { keep: kept => kept.id === subscription.id || isAppsPackSubscription(kept) })
    if (billingError) console.error('[organizations] the subscription a renewal replaces is still open at Stripe', { organizationId: organization.id, replacedBy: subscription.id, billingError })
    if (organization.status !== 'active' && !isHeldByRerun(organization)) await resumeOrganization(supabase, organization.id)
    // The Checkout carried the accounts it gave its workspaces: this only catches up what it missed.
    await resyncOrganizationItems(supabase, organization.id)
    return { organizationId: organization.id, created: false }
}

// A renewal paid for an organization that runs again (another renewal, or its last invoice paid after
// all) would bill it twice: its subscription is cancelled, and the time left comes back as credit on the
// organization's customer, which its next invoice takes.
async function discardRenewal(subscription: Stripe.Subscription, done: Opened): Promise<Opened> {
    console.error('[organizations] a renewal paid for an organization already running is cancelled', { organizationId: done.organizationId, subscription: subscription.id })
    await stripe.subscriptions.cancel(subscription.id, { invoice_now: true, prorate: true }, { idempotencyKey: `org-renewal-discarded:${subscription.id}` })
    return done
}

export type DeliveredOrganization = { organizationId: string; ownerUserId: string }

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
    if (isRefusedTrial(subscription)) return refusedTrial(supabase, meta.userId)
    // A session stays complete once its subscription is over.
    if (ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)) return 'ended'
    if (session.payment_status === 'no_payment_required' && !subscription.trial_end) return null
    // Ticked on the page; a hosted Checkout (the renewal) took it with the session itself.
    const acceptedAt = session.metadata?.[TERMS_ACCEPTED_METADATA_KEY] ?? new Date((session.created ?? Date.now() / 1000) * 1000).toISOString()
    const opened = meta.organizationId ? await renewOrganization(supabase, { ...meta, organizationId: meta.organizationId }, subscription, acceptedAt) : await openOrganization(supabase, meta, subscription, session, acceptedAt)
    if (opened === 'trialUsed') return refusedTrial(supabase, meta.userId)

    // The account that paid owns what it opened. Delivered again, it only puts back an owner lost to a
    // failure halfway, while nobody is on the team yet: after that, the team is its owners' to run. A
    // renewal is bought by an owner already, and leaves the team as it is.
    const takesOwner = !meta.organizationId && (opened.created || (await hasNoTeam(supabase, opened.organizationId)))
    const owned = takesOwner ? await addOwner(supabase, opened.organizationId, meta.userId) : false
    if (opened.created) {
        if (!owned) console.error('[organizations] a paid organization has no owner: the account that paid is gone', { organizationId: opened.organizationId, session: session.id })
        const trialEndsAt = subscription.status === 'trialing' && subscription.trial_end ? new Date(subscription.trial_end * 1000).toISOString() : null
        await afterOpening(supabase, opened.organizationId, meta, session, owned, trialEndsAt)
        if (trialEndsAt) {
            await reportWhiteLabelTrial('white_label_trial_started', opened.organizationId, subscription)
            await reportWhiteLabelTrialAdConversion(subscription)
        }
    }
    return { organizationId: opened.organizationId, ownerUserId: meta.userId }
}

// Neither may undo an organization already paid for: each is logged and left behind.
// `trialEndsAt`: it opened on its free trial, which ends then. Its owner gets the trial's receipt
// instead of the welcome.
async function afterOpening(supabase: Client, organizationId: string, meta: OrganizationCheckoutMetadata, session: Stripe.Checkout.Session, owned: boolean, trialEndsAt: string | null): Promise<void> {
    const locale = isLocale(meta.locale) ? meta.locale : undefined
    const { data: organization } = await selectMaybeSingle(supabase, 'organizations', ['slug'] as const, { id: organizationId })
    await Promise.allSettled([
        announceNewOrganization({ organizationId, name: meta.name, slug: organization?.slug ?? meta.slug, workspaces: meta.workspaces, email: session.customer_details?.email ?? null, ownerMissing: !owned, trial: !!trialEndsAt }).catch(err =>
            console.error('[organizations] the team was not told of a new organization', organizationId, err),
        ),
        owned ? welcomeOwner(supabase, organizationId, meta.workspaces, trialEndsAt, locale).catch(err => console.error('[organizations] the welcome email did not leave', organizationId, err)) : null,
    ])
}

function welcomeOwner(supabase: Client, organizationId: string, workspaces: number, trialEndsAt: string | null, locale: Locale | undefined): Promise<boolean> {
    return trialEndsAt ? noticeOrganizationTrialStarted(supabase, organizationId, { workspaces, trialEndsAt }, locale) : welcomeOrganization(supabase, organizationId, locale)
}

export type CheckoutReturn = { state: 'ready' } | { state: 'pending' } | { state: 'canceled'; workspaces: number | null } | { state: 'trialUsed'; workspaces: number }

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
    if (delivered === 'ended') return (await isOnATeam(account.userId)) ? { state: 'ready' } : { state: 'canceled', workspaces: meta.workspaces }
    return delivered ? { state: 'ready' } : { state: 'pending' }
}

async function isOnATeam(userId: string): Promise<boolean> {
    const { data, error } = await selectCount(createServiceRoleClient(), 'organization_members', { user_id: userId })
    if (error || data === null) throw new Error(error?.message ?? 'Could not count the teams')
    return data > 0
}
