import type Stripe from 'stripe'
import { isAppsPackSubscription } from './apps-pack'
import { isLifetimeAddonsSubscription } from './lifetime-addons'
import { isTemplateSubscription } from './marketplace'
import { isOrganizationSubscription } from './white-label'

export type SubscriptionKind = 'apps_pack' | 'organization' | 'lifetime_addons' | 'template' | 'plan'

// The order matters: an organization bills no workspace at all, and its apps pack shares its customer;
// the slots of a lifetime workspace and a template share the customer of a plan, so the plan is
// whatever is left.
export function subscriptionKindOf(subscription: Stripe.Subscription): SubscriptionKind {
    if (isAppsPackSubscription(subscription)) return 'apps_pack'
    if (isOrganizationSubscription(subscription)) return 'organization'
    if (isLifetimeAddonsSubscription(subscription)) return 'lifetime_addons'
    if (isTemplateSubscription(subscription)) return 'template'
    return 'plan'
}

export type SubscriptionHandlers = Partial<Record<SubscriptionKind, (subscription: Stripe.Subscription) => Promise<unknown>>>

// A kind left out of the handlers is ignored on purpose.
export async function routeSubscription(subscription: Stripe.Subscription, handlers: SubscriptionHandlers): Promise<void> {
    await handlers[subscriptionKindOf(subscription)]?.(subscription)
}
