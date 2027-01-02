import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { SubscriptionState } from '@/ee/services/billing'

import { MachinePanel } from './MachinePanel'
import { minPacksFor, tooFullFor, type MachineDraft } from './useMachineChange'
import type { TilesData } from './views'

vi.mock('@/ee/lib/billing/plan-payment', () => ({ runPlanChange: vi.fn() }))
vi.mock('../usePlanQuote', () => ({ usePlanQuote: () => null }))

const large = (usedDiskGib: number | null) => ({ size: 'large' as const, diskGib: 150, usedDiskGib })

describe('tooFullFor', () => {
    it('refuses a smaller disk that what the machine holds would fill past three quarters', () => {
        expect(tooFullFor(large(55), 'medium', 0, 0)).toBe(true)
        expect(tooFullFor(large(48), 'medium', 0, 0)).toBe(true)
        expect(tooFullFor(large(45), 'medium', 0, 0)).toBe(false)
        expect(tooFullFor(large(55), 'medium', 1, 0)).toBe(false)
    })

    it('never refuses a disk at least as large as the machine has, nor a machine that never reported', () => {
        expect(tooFullFor(large(149), 'large', 0, 0)).toBe(false)
        expect(tooFullFor(large(null), 'small', 0, 0)).toBe(false)
        expect(tooFullFor(null, 'small', 0, 0)).toBe(false)
    })

    it('counts the storage the team gave the workspace as part of every size it could pick', () => {
        const giftedSmall = { size: 'small' as const, diskGib: 30, usedDiskGib: 21.8 }
        expect(tooFullFor(giftedSmall, 'small', 0, 10)).toBe(false)
        expect(tooFullFor(giftedSmall, 'small', 0, 0)).toBe(true)
    })
})

describe('minPacksFor', () => {
    it('is the fewest packs the data still fits in', () => {
        expect(minPacksFor(large(10), 'small', 10, 0)).toBe(0)
        expect(minPacksFor(large(52), 'small', 10, 0)).toBe(1)
        expect(minPacksFor(large(55), 'small', 10, 0)).toBe(2)
        expect(minPacksFor(large(120), 'medium', 10, 0)).toBe(2)
        expect(minPacksFor(large(55), 'small', 10, 10)).toBe(1)
    })
})

const TRIAL: SubscriptionState = {
    entitled: true,
    status: 'trialing',
    quantities: { linkedin_slot: 0, whatsapp_slot: 0, storage_pack: 0 },
    interval: 'monthly',
    currency: 'usd',
    pendingCurrency: null,
    currencyLock: null,
    machineSize: 'small',
    machine: null,
    heldMachine: { machineSize: 'small', storagePacks: 0 },
    giftedStorageGib: 0,
    pendingSwitch: null,
    monthlyDiscountCents: 0,
    addonDiscountCents: { linkedin_slot: 0, whatsapp_slot: 0, storage_pack: 0 },
    pendingDowngrade: {},
    periodEnd: '2026-12-27T18:17:53Z',
    card: { kind: 'card', brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
    nextInvoice: null,
    openInvoice: null,
    hasPaymentMethod: true,
    cancelAtPeriodEnd: false,
    paused: false,
    cancelPhase: 'trial',
    retentionOffer: null,
    partnerOffer: null,
    business: { name: null, country: null, taxId: null },
}

function machinePage(state: SubscriptionState, draft: MachineDraft | null = null): string {
    return renderToStaticMarkup(createElement(MachinePanel, { state, data: {} as TilesData, go: () => {}, onBack: () => {}, onDone: () => {}, draft }))
}

// RER-902: during the trial the larger sizes were locked behind Start Pro now, and a missing card was
// only a red line with no way to add one.
describe('MachinePanel', () => {
    it('leaves every size open during the trial', () => {
        const disabled = (page: string) => page.match(/disabled=""/g)?.length ?? 0
        const page = machinePage(TRIAL)
        expect(disabled(page)).toBeLessThan(disabled(machinePage({ ...TRIAL, status: 'past_due' })))
        expect(page).not.toContain('Start Pro now')
        expect(page).toContain('Pick a larger size to start Pro today')
    })

    it('says a larger size starts Pro today, with the whole plan as the bill', () => {
        const page = machinePage(TRIAL, { size: 'medium', packs: 0 })
        expect(page).toContain('Starts Pro today')
        expect(page).toMatch(/Start Pro · pay/)
        expect(page).toContain('Visa •••• 4242')
    })

    it('offers to add a payment method where one is missing, and holds the payment until then', () => {
        const page = machinePage({ ...TRIAL, card: null, hasPaymentMethod: false }, { size: 'large', packs: 0 })
        expect(page).toMatch(/>Add a payment method<\/button>/)
        expect(page).toContain('Add a payment method first.')
    })

    it('charges the change on Link when it is what pays the plan (RER-2162)', () => {
        const page = machinePage({ ...TRIAL, card: { kind: 'link', email: 'ada@example.com' } }, { size: 'large', packs: 0 })
        expect(page).toContain('ada@example.com')
        expect(page).toMatch(/>Change<\/button>/)
        expect(page).not.toContain('No card on file')
    })

    it('bills a paid plan as an upgrade, without starting anything', () => {
        const page = machinePage({ ...TRIAL, status: 'active', cancelPhase: 'paid' }, { size: 'large', packs: 0 })
        expect(page).not.toContain('Starts Pro today')
        expect(page).toMatch(/Upgrade/)
    })

    it('says the storage given back with a larger size stays until the renewal', () => {
        const paid: SubscriptionState = { ...TRIAL, status: 'active', cancelPhase: 'paid', quantities: { ...TRIAL.quantities, storage_pack: 3 }, heldMachine: { machineSize: 'small', storagePacks: 3 } }
        const page = machinePage(paid, { size: 'large', packs: 0 })
        expect(page).toMatch(/Upgrade/)
        expect(page).toContain('What you give back stays until')
        expect(machinePage(paid, { size: 'large', packs: 3 })).not.toContain('What you give back stays until')
    })
})
