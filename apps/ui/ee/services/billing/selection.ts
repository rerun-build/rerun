import { ADDON_KEYS, ADDON_MAX_QUANTITIES, BILLING_INTERVALS, INCLUDED_MACHINE_SIZE, ZERO_QUANTITIES, isMachineSize, parseMachineSize, type AddonQuantities, type BillingInterval, type MachineSize } from '@/ee/lib/billing/plans'
import { basePriceId, machineOfItems, machinePriceId, priceIdForAddon, quantitiesFromItems } from '@/ee/lib/billing/stripe'
import { AppError } from '@/lib/i18n/action-error'
import type Stripe from 'stripe'

// What the dialogs send. A selection that leaves out the machine size or the storage packs keeps the
// ones the subscription already pays for: a tab opened before they were sold changes its app slots
// without taking them away.
export type PlanSelection = {
    quantities: Omit<AddonQuantities, 'storage_pack'> & { storage_pack?: number }
    interval: BillingInterval
    machineSize?: MachineSize
}

// A selection with every part of the plan said.
export type FullPlanSelection = { quantities: AddonQuantities; interval: BillingInterval; machineSize: MachineSize }

// Fills what a selection leaves out with what `current` already pays for: nothing on a new subscription.
export function fullSelection(selection: PlanSelection, current: { quantities: AddonQuantities; machineSize: MachineSize } = { quantities: ZERO_QUANTITIES, machineSize: INCLUDED_MACHINE_SIZE }): FullPlanSelection {
    return {
        quantities: { ...selection.quantities, storage_pack: selection.quantities.storage_pack ?? current.quantities.storage_pack },
        interval: selection.interval,
        machineSize: selection.machineSize ?? current.machineSize,
    }
}

export function selectionOfSubscription(subscription: Stripe.Subscription, selection: PlanSelection): FullPlanSelection {
    return fullSelection(selection, { quantities: quantitiesFromItems(subscription.items.data).quantities, machineSize: machineOfItems(subscription.items.data).size })
}

export function assertValidSelection(selection: FullPlanSelection): void {
    assertValidQuantities(selection.quantities)
    if (!BILLING_INTERVALS.includes(selection.interval)) throw new AppError('invalidBillingInterval')
    if (!isMachineSize(selection.machineSize)) throw new AppError('invalidMachineSize')
}

export function planLineItems({ quantities, interval, machineSize }: FullPlanSelection): { price: string; quantity: number }[] {
    return [
        { price: basePriceId(interval), quantity: 1 },
        ...(machineSize === INCLUDED_MACHINE_SIZE ? [] : [{ price: machinePriceId(machineSize, interval), quantity: 1 }]),
        ...ADDON_KEYS.filter(key => quantities[key] > 0).map(key => ({ price: priceIdForAddon(key, interval), quantity: quantities[key] })),
    ]
}

// A selection stored as a JSON string in Stripe metadata, read back defensively.
export function parsePlanSelection(raw: string | undefined): FullPlanSelection | null {
    if (!raw) return null
    try {
        const parsed = JSON.parse(raw) as Partial<FullPlanSelection>
        // Only the add-ons still sold: a selection stored before the agent pack was retired still carries it.
        const quantities = Object.fromEntries(ADDON_KEYS.map(key => [key, parsed.quantities?.[key] ?? ZERO_QUANTITIES[key]])) as AddonQuantities
        const selection = { quantities, interval: parsed.interval as BillingInterval, machineSize: parseMachineSize(parsed.machineSize) }
        assertValidSelection(selection)
        return selection
    } catch {
        return null
    }
}

function assertValidQuantities(target: AddonQuantities): void {
    for (const key of ADDON_KEYS) {
        if (!Number.isInteger(target[key]) || target[key] < 0 || target[key] > ADDON_MAX_QUANTITIES[key]) throw new AppError('invalidAddonQuantity')
    }
}
