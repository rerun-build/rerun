import 'server-only'
import { captureServer } from '@rerun/analytics/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isSelfServeWorkspaceCount, TRIAL_DAYS, WHITE_LABEL_MIN_WORKSPACES, WHITE_LABEL_SELF_SERVE_MAX, whiteLabelMonthlyCents, type Currency } from '@rerun/contracts'
import { headers } from 'next/headers'
import type Stripe from 'stripe'

import type { Database } from '@/app/api/database.types'
import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { checkoutConversion } from '@/ee/lib/billing/ad-conversions'
import { attributionMetadata } from '@/ee/lib/billing/attribution'
import { WHITE_LABEL_TERMS_VERSION } from '@/ee/lib/billing/consent'
import { subscriptionColumns } from '@/ee/lib/billing/organization-seats'
import { idOf, stripe } from '@/ee/lib/billing/stripe'
import { ENDED_SUBSCRIPTION_STATUSES, isPlanNotStarted, organizationCheckoutMetadata, whiteLabelPriceId, type OrganizationCheckoutMetadata } from '@/ee/lib/billing/white-label'
import { CONSOLE_CHECKOUT_PARAM, CONSOLE_NEW_WORKSPACE } from '@/ee/lib/organizations/console-routes'
import { newClientSchema, type CreatedClient, type NewClient } from '@/ee/lib/organizations/new-client'
import { assertAiProfileFits } from '@/ee/services/organization-ai-profiles.service'
import { organizationContextFor, type OrganizationContext } from '@/ee/services/organization-context.service'
import { pendingInvitationUrl } from '@/ee/services/organization-members.service'
import { claimTrialCard, isRefusedTrial } from '@/ee/services/organization-trial-card.service'
import { createOrganizationWorkspaceFor, workspaceNameOf, workspaceOfExternalId, workspaceRegionOf, type StartingCredit } from '@/ee/services/organization-workspaces.service'
import { AppError } from '@/lib/i18n/action-error'
import { requestLocale } from '@/lib/i18n/request-locale'
import { requestOrigin } from '@/lib/request-host'
import { selectCount, selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'

// The free trial of an organization already open starts with its first client: the client is written
// down, the card is taken by Checkout in the console, then the plan starts and the client is created, by
// whichever comes first of the webhook and the agency's browser.

type Client = SupabaseClient<Database>
type OrganizationUpdate = Database['public']['Tables']['organizations']['Update']
type CheckoutStartInsert = Database['public']['Tables']['organization_checkout_starts']['Insert']
type CheckoutStartUpdate = Database['public']['Tables']['organization_checkout_starts']['Update']

// The same for every organization: its first client is created once, whoever asks for it.
const FIRST_CLIENT = 'rerun-first-client'

// Far more than a workspace takes to be written with its members.
const MADE_WITHIN_MS = 2 * 60_000

export type OrganizationCheckoutSession = { clientSecret: string; sessionId: string; adConversion: ReturnType<typeof checkoutConversion> }

// `trial: false` for a card that already had its trial: the first month is paid, and every workspace opens.
type PlanStart = { workspaces: number; trial: boolean; currency: Currency; client: NewClient }

// Rendered by the console itself (`ui_mode: 'elements'`), like the plan: Stripe's own page names its
// button for a binding order even when nothing is due. The terms are the page's own checkbox, recorded on
// the session by acceptOrganizationTerms, because this mode refuses `custom_text`.
export async function createPlanCheckout(ctx: OrganizationContext, { workspaces, trial, currency, client }: PlanStart): Promise<OrganizationCheckoutSession> {
    const { supabase, organization, userId, userEmail } = ctx
    if (!isPlanNotStarted(organization)) throw new AppError('organizationStillSubscribed')
    if (!isSelfServeWorkspaceCount(workspaces)) throw new AppError('organizationWorkspaceCount', { min: WHITE_LABEL_MIN_WORKSPACES, max: WHITE_LABEL_SELF_SERVE_MAX })
    // What would refuse the client is said now, not once the card is taken.
    workspaceNameOf(client.name)
    await workspaceRegionOf(client.region)
    if (client.aiProfileId) await assertAiProfileFits(ctx, client.aiProfileId, client.aiData)
    await closeOpenCheckouts(supabase, organization.id)

    const metadata = {
        ...organizationCheckoutMetadata({ userId, name: organization.name, slug: organization.slug, workspaces, termsVersion: WHITE_LABEL_TERMS_VERSION, locale: await requestLocale(), organizationId: organization.id, starts: true, color: null, iconUrl: null }),
        ...(await sourceOfAccount(supabase, userId)),
    }
    const checkout = await stripe.checkout.sessions.create({
        mode: 'subscription',
        ...(userEmail ? { customer_email: userEmail } : {}),
        client_reference_id: userId,
        currency,
        line_items: [{ price: whiteLabelPriceId(), quantity: workspaces }],
        // Card only, taken even for the trial: a delayed method never pays the first invoice in time.
        payment_method_types: ['card'],
        payment_method_collection: 'always',
        billing_address_collection: 'required',
        automatic_tax: { enabled: true },
        tax_id_collection: { enabled: true },
        subscription_data: { metadata, description: `Rerun White Label: ${organization.name}`, ...(trial ? { trial_period_days: TRIAL_DAYS } : {}) },
        metadata,
        ui_mode: 'elements',
        // Only reached by a card that leaves the page to authenticate, back on the host the team is using.
        // {CHECKOUT_SESSION_ID} is a Stripe literal, not a template hole to interpolate.
        return_url: `${requestOrigin(await headers())}${CONSOLE_NEW_WORKSPACE}?${CONSOLE_CHECKOUT_PARAM}={CHECKOUT_SESSION_ID}`,
    })
    if (!checkout.client_secret) throw new Error('Stripe did not return a checkout secret')
    await keepWaitingClient(ctx, { workspaces, client, checkoutSessionId: checkout.id })
    return { clientSecret: checkout.client_secret, sessionId: checkout.id, adConversion: checkoutConversion(checkout.id, whiteLabelMonthlyCents(workspaces, currency), currency, [whiteLabelPriceId()]) }
}

// One checkout at a time: the ones another tab or another Admin left open would sell the plan twice. One
// already paid is starting the plan, so no other is opened.
async function closeOpenCheckouts(supabase: Client, organizationId: string): Promise<void> {
    const { data, error } = await selectMany(supabase, 'organization_checkout_starts', ['checkout_session_id'] as const, { organization_id: organizationId, checkout_session_id: { notNull: true } })
    if (error) throw new Error(error.message)
    for (const { checkout_session_id: id } of data ?? []) if (id && (await isPaidOrClose(id))) throw new AppError('organizationPlanStarting')
}

async function isPaidOrClose(sessionId: string): Promise<boolean> {
    const read = () => stripe.checkout.sessions.retrieve(sessionId, { expand: ['subscription'] })
    let session = await read()
    if (session.status === 'open') {
        try {
            await stripe.checkout.sessions.expire(sessionId)
            return false
        } catch (err) {
            session = await read()
            if (session.status === 'open') throw err
        }
    }
    const subscription = session.subscription
    if (session.status !== 'complete' || !subscription || typeof subscription === 'string') return false
    return !isRefusedTrial(subscription) && !ENDED_SUBSCRIPTION_STATUSES.includes(subscription.status)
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

// --- The plan ------------------------------------------------------------------------------------

type StartedPlan = { organizationId: string; created: boolean }

// Written only while the organization has no subscription: of two checkouts completed at once, one starts
// the plan and the other is cancelled.
export async function startPlan(supabase: Client, meta: OrganizationCheckoutMetadata & { organizationId: string }, subscription: Stripe.Subscription, session: Stripe.Checkout.Session, acceptedAt: string): Promise<StartedPlan | 'trialUsed'> {
    const done = { organizationId: meta.organizationId, created: false }
    const { data: organization, error } = await selectMaybeSingle(supabase, 'organizations', ['stripe_subscription_id', 'ended_at'] as const, { id: meta.organizationId })
    if (error) throw new Error(error.message)
    if (!organization) throw new Error(`The organization ${meta.organizationId} started by ${subscription.id} is gone`)
    if (organization.stripe_subscription_id === subscription.id) return done
    if (organization.stripe_subscription_id || organization.ended_at) return discardSubscription(supabase, subscription, done)

    const card = await claimTrialCard(supabase, session, subscription)
    if (card === 'trialUsed') return 'trialUsed'
    const { data: claimed, error: writeError } = await supabase
        .from('organizations')
        .update<OrganizationUpdate>({ ...subscriptionColumns(subscription), billing: 'stripe', terms_version: meta.termsVersion, terms_accepted_at: acceptedAt, trial_card_fingerprint: card.fingerprint })
        .eq('id', meta.organizationId)
        .is('stripe_subscription_id', null)
        .select('id')
    if (writeError) throw new Error(writeError.message)
    if (claimed?.length) return { ...done, created: true }
    return (await holdsSubscription(supabase, meta.organizationId, subscription.id)) ? done : discardSubscription(supabase, subscription, done)
}

// The webhook and the browser deliver one session together: the one that wrote nothing cancels nothing.
export async function holdsSubscription(supabase: Client, organizationId: string, subscriptionId: string): Promise<boolean> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['stripe_subscription_id'] as const, { id: organizationId })
    if (error) throw new Error(error.message)
    return data?.stripe_subscription_id === subscriptionId
}

// A subscription paid for an organization that already runs on another one would bill it twice: it is
// cancelled. On the organization's own customer, the time left comes back as credit, which its next invoice
// takes. On another customer no invoice would ever take it, so what was paid goes back to the card, before the
// cancellation: a subscription already over is not delivered again.
export async function discardSubscription(supabase: Client, subscription: Stripe.Subscription, done: StartedPlan): Promise<StartedPlan> {
    console.error('[organizations] a subscription paid for an organization already running is cancelled', { organizationId: done.organizationId, subscription: subscription.id })
    const { data: organization, error } = await selectMaybeSingle(supabase, 'organizations', ['stripe_customer_id'] as const, { id: done.organizationId })
    if (error) throw new Error(error.message)
    const credited = organization?.stripe_customer_id === idOf(subscription.customer)
    if (!credited) await refundFirstInvoice(subscription)
    await stripe.subscriptions.cancel(subscription.id, { invoice_now: credited, prorate: credited }, { idempotencyKey: `org-renewal-discarded:${subscription.id}` })
    return done
}

// By a credit note, which takes the tax back with it.
async function refundFirstInvoice(subscription: Stripe.Subscription): Promise<void> {
    const invoiceId = idOf(subscription.latest_invoice)
    if (!invoiceId) return
    const invoice = await stripe.invoices.retrieve(invoiceId)
    const left = invoice.amount_paid - invoice.post_payment_credit_notes_amount
    if (left <= 0) return
    await stripe.creditNotes.create({ invoice: invoiceId, amount: left, refund_amount: left, reason: 'duplicate' }, { idempotencyKey: `org-duplicate-refunded:${subscription.id}` })
}

// The reminders of a trial not started stop, and the client waits on: it opens with the first month paid.
export async function rememberRefusedTrial(supabase: Client, organizationId: string): Promise<void> {
    const { error } = await supabase.from('organization_checkout_starts').update<CheckoutStartUpdate>({ trial_refused_at: new Date().toISOString() }).eq('organization_id', organizationId)
    if (error) console.error('[organizations] a refused trial was not recorded, its reminder may promise a trial', organizationId, error)
}

// --- Its first client ----------------------------------------------------------------------------

// With the checkout it is paid in: an organization with several Admins may hold one client for each.
async function keepWaitingClient({ supabase, organization, userId }: OrganizationContext, { workspaces, client, checkoutSessionId }: { workspaces: number; client: NewClient; checkoutSessionId: string }): Promise<void> {
    const { error } = await supabase
        .from('organization_checkout_starts')
        .upsert<CheckoutStartInsert>({ user_id: userId, organization_id: organization.id, name: organization.name, workspaces, client, checkout_session_id: checkoutSessionId, started_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw new Error(error.message)
}

export type WaitingClient = { client: NewClient; workspaces: number; trialRefused: boolean }

// The client filled in before the card, until its workspace exists: the one paid in `checkoutSessionId`, the
// last one filled in without it.
export async function readWaitingClient(supabase: Client, organizationId: string, checkoutSessionId?: string): Promise<WaitingClient | null> {
    const filters = { organization_id: organizationId, client: { notNull: true }, ...(checkoutSessionId ? { checkout_session_id: checkoutSessionId } : {}) } as const
    const { data, error } = await selectMany(supabase, 'organization_checkout_starts', ['client', 'workspaces', 'trial_refused_at'] as const, filters, { column: 'started_at', ascending: false }, 1)
    if (error) throw new Error(error.message)
    const start = data?.[0]
    const client = newClientSchema.safeParse(start?.client)
    if (!start || !client.success) return null
    if ((await workspaceOfExternalId(supabase, organizationId, FIRST_CLIENT)) !== null) return null
    return { client: client.data, workspaces: start.workspaces, trialRefused: !!start.trial_refused_at }
}

async function forgetWaitingClient(supabase: Client, organizationId: string): Promise<void> {
    const { error } = await supabase.from('organization_checkout_starts').update<CheckoutStartUpdate>({ client: null }).eq('organization_id', organizationId)
    if (error) console.error('[organizations] a client already created is still waiting', organizationId, error)
}

// The client of a plan that started, made once: a second call answers the workspace already there, or
// `pending` while another delivery is still making it. Null when no client was filled in.
export async function createWaitingClient(ctx: OrganizationContext, checkoutSessionId?: string): Promise<CreatedClient | 'pending' | null> {
    const { supabase, organization } = ctx
    const waiting = await readWaitingClient(supabase, organization.id, checkoutSessionId)
    if (!waiting) return readFirstClient(ctx)
    const { replayed, ...created } = await makeClient(ctx, waiting.client, FIRST_CLIENT)
    if (replayed) return readFirstClient(ctx)
    await forgetWaitingClient(supabase, organization.id)
    return created
}

// Any client of a plan that runs. One still waiting for its card is replaced by it.
export async function createClient(ctx: OrganizationContext, client: NewClient, starting: StartingCredit | null): Promise<CreatedClient> {
    const { replayed: _, ...created } = await makeClient(ctx, client, null, starting)
    await forgetWaitingClient(ctx.supabase, ctx.organization.id)
    return created
}

async function makeClient(ctx: OrganizationContext, client: NewClient, externalId: string | null, starting: StartingCredit | null = null): Promise<CreatedClient & { replayed: boolean }> {
    const input = {
        name: client.name,
        externalId,
        members: client.invites.map(({ email, role }) => ({ email, role, boxScope: 'all' as const, notify: true })),
        region: client.region,
        aiData: client.aiData,
        aiProfileId: client.aiProfileId,
        iconUrl: client.iconUrl,
        locale: client.locale,
    }
    const { workspaceId, replayed, creditFailed } = await createOrganizationWorkspaceFor(ctx, input, starting)
    if (!replayed) {
        const created = { first: externalId === FIRST_CLIENT, invited: client.invites.length, organization_id: ctx.organization.id }
        await captureServer(ctx.organization.id, 'white_label_client_created', created, { anonymous: true }).catch(err => console.error('[organizations] a new client was not reported', workspaceId, err))
    }
    return { workspaceId, name: client.name, invited: client.invites.map(invite => invite.email), inviteUrl: await firstInviteUrl(ctx, workspaceId, client.invites[0]?.email), creditFailed, replayed }
}

async function firstInviteUrl(ctx: OrganizationContext, workspaceId: number, email: string | undefined): Promise<string | null> {
    if (!email) return null
    return pendingInvitationUrl(ctx, workspaceId, email).catch(err => {
        console.error('[organizations] the invitation link of a new client could not be read', workspaceId, err)
        return null
    })
}

// Its workspace is written before its people are invited, and taken back when one of them fails: it is there
// for good once the client is forgotten, or after a while if forgetting it is what failed.
async function readFirstClient(ctx: OrganizationContext): Promise<CreatedClient | 'pending' | null> {
    const { supabase, organization } = ctx
    const workspaceId = await workspaceOfExternalId(supabase, organization.id, FIRST_CLIENT)
    if (workspaceId === null) return null
    const [{ data: workspace }, { data: waiting }] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', ['name', 'created_at'] as const, { id: workspaceId }),
        selectCount(supabase, 'organization_checkout_starts', { organization_id: organization.id, client: { notNull: true } }),
    ])
    if (waiting && workspace?.created_at && Date.now() - Date.parse(workspace.created_at) < MADE_WITHIN_MS) return 'pending'
    const [{ data: invitations }, { data: members }] = await Promise.all([
        selectMany(supabase, 'workspace_invitations', ['email'] as const, { workspace_id: workspaceId, status: 'pending' }, { column: 'created_at' }),
        selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: workspaceId }),
    ])
    const invited = (invitations ?? []).map(invitation => invitation.email)
    return { workspaceId, name: workspace?.name ?? '', invited, creditFailed: false, inviteUrl: members?.length ? null : await firstInviteUrl(ctx, workspaceId, invited[0]) }
}

export type FirstClient = ({ state: 'created' } & CreatedClient) | { state: 'failed'; name: string } | { state: 'pending' }

const stateOf = (client: CreatedClient | 'pending'): FirstClient => (client === 'pending' ? { state: 'pending' } : { state: 'created', ...client })

// Never undoes a plan that started: a client that could not be made waits, and the console offers to try
// again.
export async function deliverFirstClient(supabase: Client, organizationId: string, userId: string, checkoutSessionId: string): Promise<FirstClient | null> {
    const ctx = await organizationContextFor(organizationId, userId)
    if (!ctx) return null
    try {
        const created = await createWaitingClient(ctx, checkoutSessionId)
        return created && stateOf(created)
    } catch (err) {
        // The other delivery made it in between, and took the one place of the trial.
        const made = await readFirstClient(ctx).catch(() => null)
        if (made) return stateOf(made)
        console.error('[organizations] the first client of an organization was not created, it waits in its console', organizationId, err)
        const waiting = await readWaitingClient(supabase, organizationId, checkoutSessionId).catch(() => null)
        return { state: 'failed', name: waiting?.client.name ?? '' }
    }
}
