import 'server-only'

import { selectWorkspaceMembers } from '@/app/api/_auth/workspace-members'
import { ACTION_LINK_SOURCE, actionLinkPath, verifyActionLinkToken, type ActionLink, type ActionLinkAction } from '@/ee/lib/billing/action-link'
import { PLAN_SUBSCRIPTION_CONSENT } from '@/ee/lib/billing/consent'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { requestCurrency, saleCurrency } from '@/ee/lib/billing/currency'
import { stripe } from '@/ee/lib/billing/stripe'
import type { LifecycleSequenceKey } from '@/ee/lib/lifecycle/sequences'
import { getAppOrigin } from '@/lib/app-origin'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { accountEmail } from '@/lib/auth/account-email'
import { AppError } from '@/lib/i18n/action-error'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { CREDIT_PACK_OFFERS_USD, CREDIT_USD_PER_PACK, type Currency } from '@rerun/contracts'
import { reportActionLinkUsed } from '../billing-analytics.service'
import { createCreditCheckoutSessionFor } from '../credit-purchase.service'
import { CARD_TRIAL_SELECTION, PLAN_CARD_SETUP_KIND, PLAN_PAYMENT_METHOD_TYPES, planCheckoutParamsFor, startCardlessTrialFor } from './checkout'
import { ensureStripeCustomerFor } from './customer'
import { claimMoreTime, moreTimeClaimed, readMoreTimeOffer } from './more-time.service'
import { planLineItems } from './selection'
import { subscriptionHasPaymentMethod } from './subscription'

const WORKSPACE_COLUMNS = ['id', 'name', 'plan', 'subscription_status', 'stripe_customer_id', 'stripe_subscription_id', 'trial_ends_at', 'organization_id', 'billing_provider'] as const

type LinkWorkspace = { id: number; name: string | null; plan: string | null; subscription_status: string | null; stripe_customer_id: string | null; stripe_subscription_id: string | null; trial_ends_at: string | null; organization_id: string | null; billing_provider: string | null }

// The packs a `credit` link sells: the web's own, the 200 and 500 dollar ones the stores do not sell included.
export const ACTION_LINK_CREDIT_PACKS = CREDIT_PACK_OFFERS_USD.map(usd => usd / CREDIT_USD_PER_PACK)

// What the page of a link shows. `done` is a link whose step is behind the workspace already: a trial
// that started, a plan that is paid. `invalid` covers a forged, expired or foreign link alike.
// `light`: the offer of more days to someone who has not seen enough yet, whose page says so.
export type ActionLinkState = { kind: 'ready'; action: ActionLinkAction; workspaceName: string | null; light?: boolean; currency?: Currency } | { kind: 'done'; action: ActionLinkAction } | { kind: 'invalid' }

async function loadLink(token: string): Promise<{ link: ActionLink; workspace: LinkWorkspace } | null> {
    const link = verifyActionLinkToken(token)
    if (!link) return null
    const supabase = createServiceRoleClient()
    const [{ data: workspace }, { data: members }] = await Promise.all([
        selectMaybeSingle(supabase, 'workspaces', WORKSPACE_COLUMNS, { id: link.workspaceId }),
        selectWorkspaceMembers(supabase, ['user_id'] as const, { workspace_id: link.workspaceId, user_id: link.userId }),
    ])
    // Someone who left the workspace since the email does not act on it anymore.
    if (!workspace || !members?.length || isManagedWorkspace(workspace) || isLifetimePlan(workspace)) return null
    return { link, workspace }
}

async function hasCard(subscriptionId: string): Promise<boolean> {
    return subscriptionHasPaymentMethod(await stripe.subscriptions.retrieve(subscriptionId))
}

// Whether the step is still ahead of the workspace. A trial running without a card still owes one.
// Credit is always for sale. A plan a store bills has nothing to pay on the web.
async function stepAhead(link: ActionLink, workspace: LinkWorkspace): Promise<boolean> {
    if (link.action === 'credit') return true
    if (link.action === 'checkout' && isStoreBilled(workspace)) return false
    if (link.action === 'more_time') return (await readMoreTimeOffer(workspace.id, link.userId)).offered
    if (link.action === 'trial') return !workspace.trial_ends_at && !isSubscriptionEntitled(workspace.subscription_status)
    if (workspace.subscription_status === 'past_due') return true
    if (workspace.subscription_status === 'trialing' && workspace.stripe_subscription_id) return !(await hasCard(workspace.stripe_subscription_id))
    return !isSubscriptionEntitled(workspace.subscription_status)
}

export async function readActionLink(token: string): Promise<ActionLinkState> {
    const loaded = await loadLink(token)
    if (!loaded) return { kind: 'invalid' }
    const { link, workspace } = loaded
    if (link.action === 'more_time') {
        const offer = await readMoreTimeOffer(workspace.id, link.userId)
        if (offer.offered) return { kind: 'ready', action: link.action, workspaceName: workspace.name, light: offer.tier === 'light' }
    } else if (link.action === 'credit') {
        const currency = workspace.stripe_customer_id ? await saleCurrency(workspace.stripe_customer_id) : await requestCurrency()
        return { kind: 'ready', action: link.action, workspaceName: workspace.name, currency }
    } else if (await stepAhead(link, workspace)) return { kind: 'ready', action: link.action, workspaceName: workspace.name }
    // An offer that ended without being taken has nothing done to show.
    if (link.action === 'more_time' && !(await moreTimeClaimed(workspace.id))) return { kind: 'invalid' }
    return { kind: 'done', action: link.action }
}

// Where the button of a link sends its person: Stripe's own page, or the app once the trial runs.
// Every step is idempotent on Stripe's side, so a second click costs nothing. `packs` is the pack a
// `credit` link's button names, `sequence` the email the link came from.
export async function runActionLink(token: string, packs?: number, sequence?: LifecycleSequenceKey): Promise<string> {
    const origin = await getAppOrigin()
    const loaded = await loadLink(token)
    if (!loaded) return `${origin}${actionLinkPath(token)}`
    const { link, workspace } = loaded
    if (!(await stepAhead(link, workspace))) return `${origin}/`

    // Dated from the click: the step itself reports `trial_started`, which has to come after it.
    const clickedAt = new Date()
    const target = await runStep(link, workspace, { origin, token, packs, sequence })
    await reportActionLinkUsed(link, clickedAt, sequence)
    return target
}

async function runStep(link: ActionLink, workspace: LinkWorkspace, { origin, token, packs, sequence }: { origin: string; token: string; packs?: number; sequence?: LifecycleSequenceKey }): Promise<string> {
    // Back to its own page, which now says the days are there: the person may not be signed in here.
    if (link.action === 'more_time') {
        await claimMoreTime(workspace.id, link.userId)
        return `${origin}${actionLinkPath(token)}`
    }

    // The mobile app opens a `checkout` link too, which names no email: its trial is not one an email started.
    const mark: Record<string, string> = sequence ? { source: ACTION_LINK_SOURCE } : {}
    const email = await accountEmail(createServiceRoleClient(), link.userId)
    if (link.action === 'trial') {
        await startCardlessTrialFor(workspace.id, 'web', email, mark)
        return `${origin}/`
    }

    const back = `${origin}${actionLinkPath(token, { em: sequence })}`
    if (link.action === 'credit' && (!packs || !ACTION_LINK_CREDIT_PACKS.includes(packs))) throw new AppError('invalidAddonQuantity')
    const customerId = await ensureStripeCustomerFor(workspace.id, email)
    if (link.action === 'credit') return createCreditCheckoutSessionFor(workspace.id, customerId, packs!, await saleCurrency(customerId), back)

    // A declined payment is settled on its invoice, where another card can be used.
    if (workspace.subscription_status === 'past_due' && workspace.stripe_subscription_id) {
        const { data: open } = await stripe.invoices.list({ subscription: workspace.stripe_subscription_id, status: 'open', limit: 1 })
        if (open[0]?.hosted_invoice_url) return open[0].hosted_invoice_url
    }

    // A trial running without a card only needs one: the plan it is on starts with it.
    if (workspace.subscription_status === 'trialing' && workspace.stripe_subscription_id) {
        const setup = await stripe.checkout.sessions.create({
            mode: 'setup',
            customer: customerId,
            currency: await saleCurrency(customerId),
            payment_method_types: PLAN_PAYMENT_METHOD_TYPES,
            billing_address_collection: 'required',
            customer_update: { address: 'auto', name: 'auto' },
            tax_id_collection: { enabled: true },
            metadata: { kind: PLAN_CARD_SETUP_KIND, workspace_id: String(workspace.id), subscription_id: workspace.stripe_subscription_id },
            success_url: `${origin}/?billing=1`,
            cancel_url: back,
        })
        if (!setup.url) throw new Error('Stripe did not return a checkout URL')
        return setup.url
    }

    const params = await planCheckoutParamsFor(workspace.id, customerId, mark)
    const checkout = await stripe.checkout.sessions.create({
        ...params,
        ...PLAN_SUBSCRIPTION_CONSENT,
        line_items: planLineItems(CARD_TRIAL_SELECTION),
        billing_address_collection: 'required',
        success_url: `${origin}/?billing=success`,
        cancel_url: back,
    })
    if (!checkout.url) throw new Error('Stripe did not return a checkout URL')
    return checkout.url
}
