import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import type { SubscriptionState } from '@/ee/services/billing'

import { billingDate } from './bits'

// The header is the Settings dialog's own: Billing reports its description to it.
const reported = vi.hoisted(() => ({ description: '' }))
vi.mock('@/components/settings/settings-sub-page', () => ({ useSettingsSubPage: (page: { description?: string }) => void (reported.description = page.description ?? '') }))
vi.mock('@/supabase/client', () => ({ createClient: () => ({}) }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: {}, refreshWorkspace: vi.fn() }) }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live' }) }))
vi.mock('@/components/layout/FeatureFlagsProvider', () => ({ useEnabledPaidApps: () => [] }))
vi.mock('@/ee/actions/billing.actions', () => ({ resumeSubscriptionAction: vi.fn(), resumePausedSubscriptionAction: vi.fn() }))
vi.mock('../invoices', () => ({ useInvoices: () => [] }))
vi.mock('../credit-usage/useCreditUsage', () => ({ useCreditUsage: () => ({ status: 'loading' }) }))
vi.mock('../referrals/useReferrals', () => ({ useReferrals: () => ({ overview: null, error: null, retry: () => {} }) }))
vi.mock('../AppsSection', () => ({ appSlotsOf: () => ({}), useAppSlots: () => ({}) }))
vi.mock('./CreditsPanels', () => ({ creditsLeftOf: () => ({ left: 100, whole: 100 }), creditsPercent: () => 100, CreditsPanel: () => null, UsagePanel: () => null }))
vi.mock('./MachineUsage', () => ({ MachineUsage: () => null }))

const { BillingTiles } = await import('./BillingTiles')

// RER-1482: the header of Billing said "renews" a month after a JoinSecret buyer paid for three.
const PLAN: SubscriptionState = {
    entitled: true,
    status: 'active',
    quantities: { linkedin_slot: 0, whatsapp_slot: 0, slack_slot: 0, storage_pack: 0 },
    interval: 'monthly',
    machineSize: 'small',
    machine: null,
    heldMachine: { machineSize: 'small', storagePacks: 0 },
    giftedStorageGib: 0,
    pendingSwitch: null,
    monthlyDiscountCents: 0,
    addonDiscountCents: { linkedin_slot: 0, whatsapp_slot: 0, slack_slot: 0, storage_pack: 0 },
    pendingDowngrade: {},
    periodEnd: '2027-01-19T18:28:15Z',
    card: { brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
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
    it('names the offer and its end while a partner offer covers the renewals, never the renewal it covers', () => {
        expect(header({ ...PLAN, partnerOffer: { name: 'JoinSecret', endsAt: OFFER_ENDS } })).toBe(`Rerun Pro · JoinSecret offer until ${billingDate(OFFER_ENDS, 'en')}`)
    })

    it('keeps the renewal of a plan without an offer', () => {
        expect(header(PLAN)).toBe(`Rerun Pro · renews ${billingDate(PLAN.periodEnd!, 'en')}`)
    })
})
