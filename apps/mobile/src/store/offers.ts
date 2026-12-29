import { MACHINE_SIZES, MACHINE_SPECS, MAX_STORAGE_PACKS, STORAGE_PACK_GIB, STORE_PRODUCTS, storeProduct, yearlyDiscountPercent, type MachineSize, type PaidMachineSize, type StoreBilling, type StoreProduct, type StoreProductKind, type StoreSlotKind } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'

import type { PlanOffers } from '@/components/billing/bits'
import type { PurchaseOption } from '@/components/billing/PurchaseSheet'

import type { StoreItem } from './types'

const PLANS = STORE_PRODUCTS.flatMap(product => (product.kind === 'plan' ? [product] : []))

const MONTHLY_PLAN_ID = PLANS.find(plan => plan.interval === 'monthly' && plan.trial)!.id
const MONTHLY_PAID_PLAN_ID = PLANS.find(plan => plan.interval === 'monthly' && !plan.trial)!.id
export const YEARLY_PLAN_ID = PLANS.find(plan => plan.interval === 'yearly')!.id

export type PlanOffer = StoreBilling['plan']['offer']

// Apple grants a product's introductory offer to every Apple Account new to its group, whatever Rerun
// says: a workspace whose trial is spent buys the monthly plan that has none.
export function monthlyPlanId(offer: PlanOffer | undefined): string {
    return offer === 'trial' ? MONTHLY_PLAN_ID : MONTHLY_PAID_PLAN_ID
}

// The plan as the paywall shows it, priced by the store for the products it will buy: null until the
// store has priced both. The free days only where Rerun still grants them (one trial per workspace).
export function planOffers(items: Record<string, StoreItem> | null, locale: string, offer: PlanOffer | undefined): PlanOffers | null {
    const monthly = items?.[monthlyPlanId(offer)]
    const yearly = items?.[YEARLY_PLAN_ID]
    if (!monthly || !yearly) return null
    const priced = yearly.amount !== null && yearly.currency !== null
    const saving = monthly.amount && yearly.amount ? Math.round((1 - yearly.amount / (monthly.amount * 12)) * 100) : yearlyDiscountPercent()
    return {
        monthly: monthly.displayPrice,
        yearly: yearly.displayPrice,
        yearlyPerMonth: priced ? formatNumber(yearly.amount! / 12, locale, { style: 'currency', currency: yearly.currency! }) : null,
        yearlySavePercent: saving,
        trialDays: offer === 'trial' ? monthly.trialDays : null,
    }
}

// How many levels the storage sheet offers above what the workspace holds: enough to choose, few
// enough to read at a glance.
const STORAGE_LEVELS_SHOWN = 4

type Sheet = { kind: 'credit' } | { kind: 'machine' } | { kind: 'storage' } | { kind: 'slot'; app: StoreSlotKind }

type LevelKind = 'storage' | StoreSlotKind

const sizeRank = (size: MachineSize) => MACHINE_SIZES.indexOf(size)

const storeHeld = (billing: StoreBilling): StoreProduct[] => billing.options.storeProducts.flatMap(id => storeProduct(id) ?? [])

// The level this store bills of one group: Apple and Google keep one subscription per group.
function storeLevel(billing: StoreBilling, kind: LevelKind): number {
    return Math.max(0, ...storeHeld(billing).map(product => (product.kind === kind && 'level' in product ? product.level : 0)))
}

function storeMachine(billing: StoreBilling): MachineSize | null {
    return storeHeld(billing).reduce<MachineSize | null>((largest, product) => (product.kind === 'machine' && (!largest || sizeRank(product.size) > sizeRank(largest)) ? product.size : largest), null)
}

function heldTotal(billing: StoreBilling, kind: LevelKind): number {
    if (kind === 'storage') return billing.options.storagePacks
    const held: Record<StoreSlotKind, number> = { linkedin_slot: billing.options.linkedinSlots, whatsapp_slot: billing.options.whatsappSlots, slack_slot: billing.options.slackSlots, telegram_slot: billing.options.telegramSlots ?? 0 }
    return held[kind]
}

// What the workspace holds of a group beyond this store's subscription: Stripe's, billed on the web.
// It stays the workspace's whatever the store sells on top, so the store's levels never count it.
const webLevel = (billing: StoreBilling, kind: LevelKind) => Math.max(0, heldTotal(billing, kind) - storeLevel(billing, kind))

// The machine Stripe runs the workspace on: the larger of the two wins, so a size the store matches is
// the store's.
function webMachine(billing: StoreBilling): PaidMachineSize | null {
    const size = billing.options.machine
    if (size === 'small' || size === storeMachine(billing)) return null
    return size
}

export type WebHeld = { kind: 'storage'; gb: number } | { kind: 'slot'; accounts: number } | { kind: 'machine'; size: PaidMachineSize }

// What the web already gives the workspace for one sheet, shown as held beside the store's levels.
export function webHeld(sheet: Sheet, billing: StoreBilling | null): WebHeld | null {
    if (!billing || sheet.kind === 'credit') return null
    if (sheet.kind === 'machine') {
        const size = webMachine(billing)
        return size ? { kind: 'machine', size } : null
    }
    const packs = webLevel(billing, sheet.kind === 'slot' ? sheet.app : 'storage')
    if (packs === 0) return null
    return sheet.kind === 'slot' ? { kind: 'slot', accounts: packs } : { kind: 'storage', gb: packs * STORAGE_PACK_GIB }
}

function optionOf(product: StoreProduct, item: StoreItem, billing: StoreBilling): PurchaseOption | null {
    const base = { id: product.id, price: item.displayPrice }
    switch (product.kind) {
        case 'credit':
            return { ...base, kind: 'credit', credits: product.credits }
        case 'machine':
            return { ...base, kind: 'machine', size: product.size, cpu: MACHINE_SPECS[product.size].vcpus, ram: MACHINE_SPECS[product.size].memoryGib, current: storeMachine(billing) === product.size }
        case 'storage':
            return { ...base, kind: 'storage', gb: product.level * STORAGE_PACK_GIB, current: storeLevel(billing, 'storage') === product.level }
        case 'plan':
            return null
        default:
            return { ...base, kind: 'slot', accounts: product.level, current: storeLevel(billing, product.kind) === product.level }
    }
}

function belongs(product: StoreProduct, sheet: Sheet, billing: StoreBilling): boolean {
    if (sheet.kind === 'slot') return product.kind === sheet.app
    if (product.kind !== sheet.kind) return false
    if (product.kind === 'machine') {
        const web = webMachine(billing)
        return product.size === storeMachine(billing) || !web || sizeRank(product.size) > sizeRank(web)
    }
    if (product.kind === 'storage') {
        const level = storeLevel(billing, 'storage')
        if (product.level === level) return true
        return product.level > level && product.level <= level + STORAGE_LEVELS_SHOWN && product.level + webLevel(billing, 'storage') <= MAX_STORAGE_PACKS
    }
    return true
}

// What one purchase sheet offers, priced by the store, in the order of the catalogue. A product the
// store has no price for is left out.
export function purchaseOptions(sheet: Sheet, items: Record<string, StoreItem> | null, billing: StoreBilling | null): PurchaseOption[] {
    if (!items || !billing) return []
    return STORE_PRODUCTS.flatMap(product => {
        const item = items[product.id]
        if (!item || !belongs(product, sheet, billing)) return []
        const option = optionOf(product, item, billing)
        return option ? [option] : []
    })
}

// The first choice of a sheet: the next step above what the workspace holds, none at the top level.
export function defaultOption(options: PurchaseOption[]): PurchaseOption | null {
    const current = options.findIndex(option => option.current)
    return options[current + 1] ?? null
}

// The store sells to this build and the caller may buy: an admin of a workspace with something to buy.
export function sellsHere(billing: StoreBilling | null): billing is StoreBilling & { accountToken: string } {
    return Boolean(billing?.sold && billing.accountToken)
}

export function sellsKind(billing: StoreBilling | null, kind: StoreProductKind): boolean {
    return sellsHere(billing) && billing.productIds.some(id => storeProduct(id)?.kind === kind)
}

// A sheet has something above what the workspace holds to sell: none once the store's top level, or
// what the web already runs it on, is reached.
export function sheetSellsMore(sheet: Sheet, billing: StoreBilling): boolean {
    const products = STORE_PRODUCTS.filter(product => billing.productIds.includes(product.id) && belongs(product, sheet, billing))
    let current = -1
    products.forEach((product, index) => {
        if (billing.options.storeProducts.includes(product.id)) current = index
    })
    return products.length > current + 1
}
