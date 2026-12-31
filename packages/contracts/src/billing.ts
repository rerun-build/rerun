import { creditsFromUsd } from './credits.js'
import { DEFAULT_CURRENCY, type Currency } from './currency.js'
import { INCLUDED_MACHINE_SIZE, MAX_STORAGE_PACKS, type MachineSize, type PaidMachineSize } from './machine.js'
import { DAY_MS } from './durations.js'

// The subscription plan Rerun sells: one base plan extended by add-on quantities carried as items
// on the same Stripe subscription. Shared rather than app-local because the landing quotes the same
// figures as the billing dialog, and two hand-typed copies of a price drift the day one changes.
//
// Amounts are in minor units, like everything that crosses the Stripe boundary. Render them with
// `formatAmount(cents, currency)`.
//
// Each currency has its own figures, written by hand: a Stripe Price is minted in dollars and carries
// the others as `currency_options`, so a price never moves with the exchange rate.

// The currency every Stripe Price is minted in.
export const PLAN_CURRENCY = DEFAULT_CURRENCY

// The free trial every new account starts on, behind the card form. Read by the checkout, the
// lifecycle emails and every line of copy that states it, so the number is written once.
export const TRIAL_DAYS = 5

// Four agents is when a workspace becomes a team people rely on, and the point trials convert from
// (RER-1054). The paid plan has no cap: a trial builds every agent it plans, the ones past the fourth
// wait switched off until the trial converts.
export const TRIAL_ACTIVE_AGENTS = 4

// The one credit a new account gets, from signup through the end of its trial. The trial adds no
// monthly budget on top: the plan's monthly credit starts with the first charge.
export const TRIAL_CREDIT_USD = 3.5

export const TRIAL_CREDITS = creditsFromUsd(TRIAL_CREDIT_USD)

// When a trial started now is charged: Stripe counts whole days from the moment the card is saved.
export function trialEndDate(from: Date = new Date()): Date {
    return new Date(from.getTime() + TRIAL_DAYS * DAY_MS)
}

// The `billing.trialOffer` catalog.
export type TrialCopy = (key: 'limitsDuringTrial' | 'chargeLine' | 'cardlessLine', values?: Record<string, string | number>) => string

export function trialLimitsCaption(t: TrialCopy): string {
    return t('limitsDuringTrial', { agents: TRIAL_ACTIVE_AGENTS, credits: TRIAL_CREDITS })
}

// The one sentence every trial offer says, so the card form never comes as a surprise and the charge
// is announced with its amount and its date wherever the trial is sold.
export function trialChargeLine(t: TrialCopy, price: string, chargeDate: string, zero: string): string {
    return t('chargeLine', { price, date: chargeDate, zero })
}

// The same sentence for the cardless arm of the trial test: nothing is asked today, and the trial
// only turns into the plan if a card is added before it ends.
export function cardlessTrialLine(t: TrialCopy, price: string, endDate: string, zero: string): string {
    return t('cardlessLine', { price, date: endDate, zero })
}

export const BILLING_INTERVALS = ['monthly', 'yearly'] as const

export type BillingInterval = (typeof BILLING_INTERVALS)[number]

// The app slots and the storage packs: quantities of items on the plan subscription.
export const ADDON_KEYS = ['linkedin_slot', 'whatsapp_slot', 'storage_pack'] as const

export type AddonKey = (typeof ADDON_KEYS)[number]

// Every price, per billing interval. An app slot carries no yearly discount: each one is an account
// Rerun pays for by the month. Nor does a storage pack: the disk is rented by the month too.
const PLAN_PRICES: Record<Currency, Record<BillingInterval, Record<'base' | AddonKey, number>>> = {
    usd: {
        monthly: { base: 2900, linkedin_slot: 900, whatsapp_slot: 900, storage_pack: 1000 },
        yearly: { base: 27600, linkedin_slot: 10800, whatsapp_slot: 10800, storage_pack: 12000 },
    },
    eur: {
        monthly: { base: 2700, linkedin_slot: 850, whatsapp_slot: 850, storage_pack: 950 },
        yearly: { base: 25800, linkedin_slot: 10200, whatsapp_slot: 10200, storage_pack: 11400 },
    },
}

export const PLAN_PRICES_CENTS = PLAN_PRICES[PLAN_CURRENCY]

export function addonPriceCents(key: AddonKey, interval: BillingInterval = 'monthly', currency: Currency = PLAN_CURRENCY): number {
    return PLAN_PRICES[currency][interval][key]
}

// How many of each add-on one workspace may hold.
export const ADDON_MAX_QUANTITIES: Record<AddonKey, number> = { linkedin_slot: 1000, whatsapp_slot: 1000, storage_pack: MAX_STORAGE_PACKS }

// What a size above the included one adds to the plan, per billing interval: one item on the
// subscription, whose price changes with the size. Yearly carries the plan's discount.
const MACHINE_PRICES: Record<Currency, Record<BillingInterval, Record<PaidMachineSize, number>>> = {
    usd: { monthly: { medium: 2000, large: 7000 }, yearly: { medium: 19200, large: 67200 } },
    eur: { monthly: { medium: 1900, large: 6600 }, yearly: { medium: 18200, large: 63300 } },
}

export const MACHINE_PRICES_CENTS = MACHINE_PRICES[PLAN_CURRENCY]

export function machinePriceCents(size: MachineSize, interval: BillingInterval = 'monthly', currency: Currency = PLAN_CURRENCY): number {
    return size === INCLUDED_MACHINE_SIZE ? 0 : MACHINE_PRICES[currency][interval][size]
}

export function basePriceCents(interval: BillingInterval = 'monthly', currency: Currency = PLAN_CURRENCY): number {
    return PLAN_PRICES[currency][interval].base
}

// The base prices of before the current one, still billed to the workspaces that subscribed back then,
// by what they cost in dollars: what each costs in another currency.
const LEGACY_BASE_PRICES: Record<number, Record<Currency, number>> = {
    2400: { usd: 2400, eur: 2200 },
    4900: { usd: 4900, eur: 4600 },
    46800: { usd: 46800, eur: 44000 },
}

// null when Rerun has no figure of its own for it in that currency.
export function legacyBasePriceCents(usdCents: number, currency: Currency): number | null {
    return currency === PLAN_CURRENCY ? usdCents : (LEGACY_BASE_PRICES[usdCents]?.[currency] ?? null)
}

// The lifetime plan sold on its unlisted page, paid once.
export const LIFETIME_PRICE_CENTS: Record<Currency, number> = { usd: 8000, eur: 7500 }

// The base plan sold through a partner's page: one charge for the first months, then the monthly plan.
// Read by the landing for the figures it shows and by the app for what Stripe charges.
export const PARTNER_OFFERS = {
    joinsecret: { name: 'JoinSecret', priceCents: 900, months: 3 },
} as const

export type PartnerOfferSlug = keyof typeof PARTNER_OFFERS

export function isPartnerOfferSlug(value: string): value is PartnerOfferSlug {
    return Object.hasOwn(PARTNER_OFFERS, value)
}

// The plan runs as many coworkers as the workspace builds: there is no agent count to sell.
export const BASE_PLAN = {
    priceCents: PLAN_PRICES_CENTS.monthly.base,
    creditUsd: 5,
} as const

export const BASE_PLAN_CREDITS = creditsFromUsd(BASE_PLAN.creditUsd)

// A quantity of model spend rather than a discount, hence a whole-dollar figure and not cents:
// the models are billed to Rerun in dollars and the credit is granted in the same unit.
export const CREDIT_USD_PER_PACK = 10

export const CREDITS_PER_PACK = creditsFromUsd(CREDIT_USD_PER_PACK)

// A pack is bought once, outside the plan, and its credit never expires: no renewal resets it. No
// discount on it either: a dollar of the pack is a dollar of credit, and a model call takes off what
// OpenRouter charged times the hub's RERUN_CREDIT_PRICE_MULTIPLIER. The credit is counted in dollars
// whatever it was paid in: the euro price only follows the exchange rate closely enough not to sell it
// at a loss.
const CREDIT_PACK_PRICES: Record<Currency, number> = { usd: 1000, eur: 950 }

export const CREDIT_PACK_PRICE_CENTS = CREDIT_PACK_PRICES[PLAN_CURRENCY]

// What `creditUsd` dollars of credit cost.
export function creditPriceCents(creditUsd: number, currency: Currency = PLAN_CURRENCY): number {
    return Math.round((creditUsd * CREDIT_PACK_PRICES[currency]) / CREDIT_USD_PER_PACK)
}

export const MAX_CREDIT_PACKS_PER_PURCHASE = 100

// The amounts the Rerun credits page sells, in whole dollars: each one is a number of packs.
export const CREDIT_PACK_OFFERS_USD = [10, 20, 50, 100, 200, 500] as const

// What an organization buys for its reserve, in whole dollars at the same price as a workspace's
// credit. The ceiling bounds one payment, not the reserve: a team buys again past it.
export const ORGANIZATION_CREDIT_PACKS_USD = [50, 100, 250, 500] as const

export const ORGANIZATION_CREDIT_DEFAULT_USD = 100

export const ORGANIZATION_CREDIT_MIN_USD = 20

export const ORGANIZATION_CREDIT_MAX_USD = 10_000

// Monthly prices only, for the surfaces that quote a plain "per month" figure.
export const ADDONS: Record<AddonKey, { priceCents: number }> = {
    linkedin_slot: { priceCents: PLAN_PRICES_CENTS.monthly.linkedin_slot },
    whatsapp_slot: { priceCents: PLAN_PRICES_CENTS.monthly.whatsapp_slot },
    storage_pack: { priceCents: PLAN_PRICES_CENTS.monthly.storage_pack },
}

export type AddonQuantities = Record<AddonKey, number>

export const ZERO_QUANTITIES: AddonQuantities = { linkedin_slot: 0, whatsapp_slot: 0, storage_pack: 0 }

// What one invoice of the interval bills, before tax and discounts.
export function planPriceCents(quantities: AddonQuantities, interval: BillingInterval, machineSize: MachineSize = INCLUDED_MACHINE_SIZE, currency: Currency = PLAN_CURRENCY): number {
    const prices = PLAN_PRICES[currency][interval]
    return basePriceCents(interval, currency) + machinePriceCents(machineSize, interval, currency) + ADDON_KEYS.reduce((sum, key) => sum + quantities[key] * prices[key], 0)
}

export function monthlyTotalCents(quantities: AddonQuantities, currency: Currency = PLAN_CURRENCY): number {
    return planPriceCents(quantities, 'monthly', INCLUDED_MACHINE_SIZE, currency)
}

// The same plan brought back to one month, for "$39/mo, billed yearly" and for MRR.
export function perMonthCents(quantities: AddonQuantities, interval: BillingInterval, machineSize: MachineSize = INCLUDED_MACHINE_SIZE, currency: Currency = PLAN_CURRENCY): number {
    const total = planPriceCents(quantities, interval, machineSize, currency)
    return interval === 'yearly' ? Math.round(total / 12) : total
}

// The yearly saving on a whole plan (the base, its machine, its add-ons) as a whole percentage, rounded
// down like the toggle's: the add-ons carry no yearly discount, so a plan with some saves less.
export function yearlySavingPercent(quantities: AddonQuantities, machineSize: MachineSize = INCLUDED_MACHINE_SIZE, currency: Currency = PLAN_CURRENCY): number {
    return Math.floor((1 - planPriceCents(quantities, 'yearly', machineSize, currency) / (12 * planPriceCents(quantities, 'monthly', machineSize, currency))) * 100)
}

// The yearly saving on the base plan, as a whole percentage, for the interval toggle. Rounded down:
// $276 a year on $29 a month is a shade over 20 %, and the toggle never promises more than it gives.
export function yearlyDiscountPercent(currency: Currency = PLAN_CURRENCY): number {
    return Math.floor((1 - basePriceCents('yearly', currency) / (12 * basePriceCents('monthly', currency))) * 100)
}
