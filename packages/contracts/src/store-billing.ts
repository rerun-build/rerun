import { z } from 'zod'

import { BILLING_INTERVALS, CREDITS_PER_PACK } from './billing.js'
import type { ClientPlatform } from './client.js'
import { MACHINE_SIZES, MAX_STORAGE_PACKS, type PaidMachineSize } from './machine.js'

// Who bills a workspace's plan: Stripe on the web, the store the mobile app was installed from
// otherwise. Every one of them fills the same subscription columns, so the entitlement reads one shape.
export const BILLING_PROVIDERS = ['stripe', 'apple', 'google'] as const
export const billingProviderSchema = z.enum(BILLING_PROVIDERS)
export type BillingProvider = z.infer<typeof billingProviderSchema>

export const STORE_PROVIDERS = ['apple', 'google'] as const
export const storeProviderSchema = z.enum(STORE_PROVIDERS)
export type StoreProvider = z.infer<typeof storeProviderSchema>

export function isStoreProvider(provider: string | null | undefined): provider is StoreProvider {
    return (STORE_PROVIDERS as readonly string[]).includes(provider ?? '')
}

export function storeProviderOf(platform: ClientPlatform): StoreProvider {
    return platform === 'android' ? 'google' : 'apple'
}

// The stores only grant a free trial as an introductory offer on the monthly plan, set in App Store
// Connect and the Play Console. The web's trial (TRIAL_DAYS) runs behind a card and is not this one.
export const STORE_TRIAL_DAYS = 3

// What one product of the stores grants. Apple keeps one subscription per group, so a quantity is a
// level of its group: two LinkedIn accounts is level 2, an upgrade Apple prorates.
export const STORE_PRODUCT_KINDS = ['plan', 'linkedin_slot', 'whatsapp_slot', 'machine', 'storage', 'credit'] as const
export const storeProductKindSchema = z.enum(STORE_PRODUCT_KINDS)
export type StoreProductKind = z.infer<typeof storeProductKindSchema>

export const STORE_SLOT_KINDS = ['linkedin_slot', 'whatsapp_slot'] as const satisfies readonly StoreProductKind[]
export type StoreSlotKind = (typeof STORE_SLOT_KINDS)[number]

export const MAX_STORE_SLOT_LEVEL = 3

export type StoreProduct =
    | { id: string; kind: 'plan'; interval: (typeof BILLING_INTERVALS)[number]; trial?: boolean }
    | { id: string; kind: StoreSlotKind; level: number }
    | { id: string; kind: 'machine'; size: PaidMachineSize }
    | { id: string; kind: 'storage'; level: number }
    | { id: string; kind: 'credit'; credits: number }

// The credit packs sold in the stores. The 200 and 500 dollar packs of the web stay on the web.
export const STORE_CREDIT_PACKS = [1, 2, 5, 10] as const

const PREFIX = 'rerun'

// The same ids in App Store Connect and in the Play Console: the hub and the app read them from here,
// never from a setting, so a product id can not drift between the two.
export const STORE_PRODUCTS: readonly StoreProduct[] = [
    // The monthly plan twice, in the same group: the one with the free days as its introductory offer,
    // and the one without, sold to a workspace whose trial is spent. Apple grants an introductory offer
    // to every Apple ID new to the group, whatever Rerun says: only a product without one sells no trial.
    { id: `${PREFIX}.pro.monthly`, kind: 'plan', interval: 'monthly', trial: true },
    { id: `${PREFIX}.pro.monthly.paid`, kind: 'plan', interval: 'monthly' },
    { id: `${PREFIX}.pro.yearly`, kind: 'plan', interval: 'yearly' },
    ...STORE_SLOT_KINDS.flatMap(kind => Array.from({ length: MAX_STORE_SLOT_LEVEL }, (_, index) => ({ id: `${PREFIX}.${kind.replace('_slot', '')}.${index + 1}`, kind, level: index + 1 }))),
    { id: `${PREFIX}.machine.medium`, kind: 'machine', size: 'medium' },
    { id: `${PREFIX}.machine.large`, kind: 'machine', size: 'large' },
    ...Array.from({ length: MAX_STORAGE_PACKS }, (_, index) => ({ id: `${PREFIX}.storage.${index + 1}`, kind: 'storage' as const, level: index + 1 })),
    ...STORE_CREDIT_PACKS.map(packs => ({ id: `${PREFIX}.credit.${packs * CREDITS_PER_PACK}`, kind: 'credit' as const, credits: packs * CREDITS_PER_PACK })),
]

export function storeProduct(id: string): StoreProduct | null {
    return STORE_PRODUCTS.find(product => product.id === id) ?? null
}

// A consumable is bought again and again; every other product is an auto-renewable subscription.
export function isStoreSubscription(product: StoreProduct): boolean {
    return product.kind !== 'credit'
}

// Why the app may not sell the plan. `not_sold`: this server sells nothing through this store, or the
// build is too old to. `member`: only an admin runs billing. `subscribed`: the plan already runs on
// this store. `billed_on_web`: a Stripe plan in force. `other_store`: the plan runs on the other
// store. `sandbox`, `lifetime_plan`, `managed`: a workspace with no plan to buy.
export const STORE_OFFER_UNAVAILABLE_REASONS = ['not_sold', 'member', 'subscribed', 'billed_on_web', 'other_store', 'sandbox', 'lifetime_plan', 'managed'] as const
export const storeOfferUnavailableReasonSchema = z.enum(STORE_OFFER_UNAVAILABLE_REASONS)
export type StoreOfferUnavailableReason = z.infer<typeof storeOfferUnavailableReasonSchema>

const isoDate = z.string()

// GET /api/v1/billing/store: what the app may sell the workspace and what it holds. The prices, the
// currency and the length of the trial are the store's own, read on the phone. `accountToken` goes
// with every purchase (Apple's appAccountToken, Google's obfuscatedAccountId) and comes back on every
// transaction: it is how the hub ties a purchase to its workspace.
export const storeBillingSchema = z.object({
    provider: storeProviderSchema,
    // This server sells through this store, to this build.
    sold: z.boolean(),
    // An admin of a workspace that may buy: null when nothing can be bought.
    accountToken: z.uuid().nullable(),
    // The ids the app asks its store for: only what the hub would accept from this workspace. A subscriber
    // finds the plan it holds there, for Restore purchases; `plan.offer` alone says whether one is for sale.
    productIds: z.array(z.string()),
    plan: z.object({
        // `trial`: the monthly plan with its free days; `buy`: the plan without; `none`: not for sale here.
        offer: z.enum(['trial', 'buy', 'none']),
        reason: storeOfferUnavailableReasonSchema.nullable(),
        billedBy: billingProviderSchema.nullable(),
        status: z.string().nullable(),
        interval: z.enum(BILLING_INTERVALS).nullable(),
        trialEndsAt: isoDate.nullable(),
        renewsAt: isoDate.nullable(),
        cancelAt: isoDate.nullable(),
    }),
    // The credit left, in credits.
    credits: z.number(),
    // The whole credit the balance comes from (the month's and the packs'), in credits: the app colours
    // the balance as it runs low. Left out by the hubs before it.
    creditTotal: z.number().optional(),
    // What the workspace holds of each option, whoever bills it, and the product the store bills it
    // as when it is this store (the app shows it as the current choice and upgrades from it).
    options: z.object({
        machine: z.enum(MACHINE_SIZES),
        storagePacks: z.number(),
        linkedinSlots: z.number(),
        whatsappSlots: z.number(),
        // Always 0: Slack and Telegram are no longer sold, and the installed builds still read both.
        slackSlots: z.number(),
        telegramSlots: z.number().optional(),
        storeProducts: z.array(z.string()),
    }),
    // A plan or credit bought on the web is offered beside the store's: in the United States only.
    webCheckout: z.boolean(),
})
export type StoreBilling = z.infer<typeof storeBillingSchema>

// What a server that sells nothing through the stores answers: a self-hosted install, or a store not
// set up yet.
export function notSoldStoreBilling(provider: StoreProvider): StoreBilling {
    return {
        provider,
        sold: false,
        accountToken: null,
        productIds: [],
        plan: { offer: 'none', reason: 'not_sold', billedBy: null, status: null, interval: null, trialEndsAt: null, renewsAt: null, cancelAt: null },
        credits: 0,
        creditTotal: 0,
        options: { machine: 'small', storagePacks: 0, linkedinSlots: 0, whatsappSlots: 0, slackSlots: 0, telegramSlots: 0, storeProducts: [] },
        webCheckout: false,
    }
}

// POST /api/v1/billing/store/purchases: a transaction the store handed the app, for the hub to verify
// with the store and apply. Apple's is the signed transaction (a JWS), Google's the purchase token and
// its product. `restore` marks the ones sent again by Restore purchases.
export const storePurchaseRequestSchema = z.discriminatedUnion('store', [
    z.object({ store: z.literal('apple'), jws: z.string().min(1).max(20_000), restore: z.boolean().optional() }),
    z.object({ store: z.literal('google'), purchaseToken: z.string().min(1).max(2_000), productId: z.string().min(1).max(200), restore: z.boolean().optional() }),
])
export type StorePurchaseRequest = z.infer<typeof storePurchaseRequestSchema>

// `linked_elsewhere`: the purchase already belongs to another workspace. `expired`: the store says it
// is over (a restore of a lapsed subscription). `pending`: the payment has not gone through yet
// (Google Play's slow payment methods). `billed_on_web`, `other_store`, `not_sold`: the refusals of
// the offer, met at purchase time. `unknown_product`: a product this hub does not sell.
export const STORE_PURCHASE_REFUSALS = ['linked_elsewhere', 'expired', 'pending', 'billed_on_web', 'other_store', 'not_sold', 'unknown_product'] as const
export const storePurchaseRefusalSchema = z.enum(STORE_PURCHASE_REFUSALS)
export type StorePurchaseRefusal = z.infer<typeof storePurchaseRefusalSchema>

export const storePurchaseResultSchema = z.discriminatedUnion('ok', [
    z.object({ ok: z.literal(true), productId: z.string(), kind: storeProductKindSchema }),
    z.object({ ok: z.literal(false), reason: storePurchaseRefusalSchema }),
])
export type StorePurchaseResult = z.infer<typeof storePurchaseResultSchema>

// GET /api/v1/billing/store/web-checkout: the signed link to the web's checkout, United States only.
export const STORE_WEB_CHECKOUT_TARGETS = ['plan', 'credit'] as const
export const storeWebCheckoutQuerySchema = z.object({ target: z.enum(STORE_WEB_CHECKOUT_TARGETS) })
export const storeWebCheckoutSchema = z.object({ url: z.string() })
export type StoreWebCheckout = z.infer<typeof storeWebCheckoutSchema>

// The storefront the app's store answers for (ISO 3166-1 alpha-3, `USA`), sent with every billing call:
// the link to the web's checkout is only allowed in the United States.
export const STOREFRONT_HEADER = 'x-rerun-storefront'

export const US_STOREFRONT = 'USA'
