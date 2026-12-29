import type Stripe from 'stripe'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { routeSubscription, subscriptionKindOf } from './subscription-kind'

function subscription(metadata: Record<string, string>, priceIds: string[] = ['price_base']): Stripe.Subscription {
    return { id: 'sub_1', metadata, items: { data: priceIds.map(id => ({ price: { id } })) } } as unknown as Stripe.Subscription
}

afterEach(() => {
    vi.unstubAllEnvs()
})

describe('subscriptionKindOf', () => {
    it('reads each kind off the metadata', () => {
        expect(subscriptionKindOf(subscription({ kind: 'organization_subscription' }))).toBe('organization')
        expect(subscriptionKindOf(subscription({ kind: 'lifetime_addons' }))).toBe('lifetime_addons')
        expect(subscriptionKindOf(subscription({ kind: 'template_purchase' }))).toBe('template')
        expect(subscriptionKindOf(subscription({ plan: 'base' }))).toBe('plan')
    })

    it('reads an organization’s apps pack before its white label subscription, on the same customer and whatever its price', () => {
        vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_MONTHLY', 'price_white_label')
        expect(subscriptionKindOf(subscription({ kind: 'organization_apps_pack' }, ['price_apps_pack']))).toBe('apps_pack')
        expect(subscriptionKindOf(subscription({ kind: 'organization_apps_pack' }, ['price_white_label']))).toBe('apps_pack')
    })

    it('knows an organization by its white label price when the metadata says nothing', () => {
        vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_MONTHLY', 'price_white_label')
        expect(subscriptionKindOf(subscription({}, ['price_white_label']))).toBe('organization')
    })

    it('knows an organization by an older white label price, never by an apps pack price', () => {
        vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_MONTHLY', 'price_white_label')
        const on = (metadata: Record<string, string>) => ({ id: 'sub_1', metadata: {}, items: { data: [{ price: { id: 'price_older', metadata } }] } }) as unknown as Stripe.Subscription
        expect(subscriptionKindOf(on({ rerun: 'plan', key: 'white_label' }))).toBe('organization')
        expect(subscriptionKindOf(on({ rerun: 'plan', key: 'white_label_apps_pack' }))).not.toBe('organization')
    })

    it('reads an organization first, then the lifetime slots, before the template fallback on unknown prices', () => {
        vi.stubEnv('STRIPE_PRICE_WHITE_LABEL_MONTHLY', 'price_white_label')
        expect(subscriptionKindOf(subscription({ kind: 'lifetime_addons' }, ['price_white_label']))).toBe('organization')
        expect(subscriptionKindOf(subscription({ kind: 'lifetime_addons' }, ['price_unknown']))).toBe('lifetime_addons')
        expect(subscriptionKindOf(subscription({}, ['price_unknown']))).toBe('template')
    })
})

describe('routeSubscription', () => {
    it('runs the handler of the kind only, with the subscription alone', async () => {
        const handlers = { organization: vi.fn(), lifetime_addons: vi.fn(), template: vi.fn(), plan: vi.fn() }
        const template = subscription({ kind: 'template_purchase' })

        await routeSubscription(template, handlers)

        expect(handlers.template).toHaveBeenCalledWith(template)
        expect(handlers.organization).not.toHaveBeenCalled()
        expect(handlers.lifetime_addons).not.toHaveBeenCalled()
        expect(handlers.plan).not.toHaveBeenCalled()
    })

    it('does nothing for a kind without a handler', async () => {
        const plan = vi.fn()
        await expect(routeSubscription(subscription({ kind: 'template_purchase' }), { plan })).resolves.toBeUndefined()
        expect(plan).not.toHaveBeenCalled()
    })

    it('waits for the handler and passes its failure on', async () => {
        await expect(routeSubscription(subscription({ plan: 'base' }), { plan: () => Promise.reject(new Error('db down')) })).rejects.toThrow('db down')
    })
})
