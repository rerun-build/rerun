import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { SubscriptionState } from '@/ee/services/billing'

// The header is Settings' own: Billing reports its description to it.
const reported = vi.hoisted(() => ({ description: '' }))
vi.mock('@/components/settings/settings-sub-page', () => ({ useSettingsSubPage: (page: { description?: string }) => void (reported.description = page.description ?? '') }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: {}, refreshWorkspace: vi.fn() }) }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live' }) }))
vi.mock('@/components/layout/FeatureFlagsProvider', () => ({ useEnabledPaidApps: () => [] }))
vi.mock('@/ee/actions/billing.actions', () => ({ changePlanCurrencyAction: vi.fn(), resumeSubscriptionAction: vi.fn(), resumePausedSubscriptionAction: vi.fn() }))
vi.mock('../invoices', () => ({ useInvoices: () => [] }))
vi.mock('../credit-usage/useCreditUsage', () => ({ useCreditUsage: () => ({ status: 'loading' }) }))
vi.mock('../referrals/useReferrals', () => ({ useReferrals: () => ({ overview: null, error: null, retry: () => {} }) }))
vi.mock('../app-slots', () => ({ appSlotsOf: () => ({}), useAppSlots: () => ({}) }))
vi.mock('./CreditsPanels', () => ({ creditsLeftOf: () => ({ left: 100, whole: 100 }), creditsPercent: () => 100, CreditsPanel: () => null, UsagePanel: () => null }))
vi.mock('./MachineUsage', () => ({ MachineUsage: () => null }))

const { BillingTiles } = await import('./BillingTiles')

// RER-1482: the header of Billing said "renews" a month after a JoinSecret buyer paid for three. The
// renewal is now on the plan band (home-pause.test.tsx); the header only says what Billing holds.
const PLAN: SubscriptionState = {
    entitled: true,
    status: 'active',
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
    periodEnd: '2027-01-19T18:28:15Z',
    card: { kind: 'card', brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
    nextInvoice: null,
    openInvoice: null,
    hasPaymentMethod: true,
    cancelAtPeriodEnd: false,
    paused: false,
    cancelPhase: 'paid',
    retentionOffer: null,
    partnerOffer: null,
    business: { name: null, country: null, taxId: null },
}

const OFFER_ENDS = '2027-03-19T18:28:15Z'
const header = (state: SubscriptionState) => {
    renderToStaticMarkup(createElement(BillingTiles, { state, onChanged: async () => {} }))
    return reported.description
}

describe('the header of Billing', () => {
    it('never names a renewal, so an offer that covers the renewals cannot be contradicted there', () => {
        const description = 'Your plan, your credits, your machine and your invoices.'
        expect(header({ ...PLAN, partnerOffer: { name: 'JoinSecret', endsAt: OFFER_ENDS } })).toBe(description)
        expect(header(PLAN)).toBe(description)
    })
})
