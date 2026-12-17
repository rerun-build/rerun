import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { SubscriptionState } from '@/ee/services/billing'

import { billingDate } from './bits'
import type { TilesData } from './views'

// A pause locks the plan from the day it is taken, weeks before the workspace sleeps: Billing said
// nothing of it, kept promising a renewal that would be voided, and offered no way out.

const session = vi.hoisted(() => ({ workspace: {} as Record<string, unknown> }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: session.workspace, refreshWorkspace: vi.fn() }) }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCan: () => true }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live' }) }))
vi.mock('@/ee/actions/billing.actions', () => ({ resumeSubscriptionAction: vi.fn(), resumePausedSubscriptionAction: vi.fn() }))
vi.mock('./CreditsPanels', () => ({ creditsLeftOf: () => ({ left: 100, whole: 100 }), creditsPercent: () => 100 }))
vi.mock('./MachineUsage', () => ({ MachineUsage: () => null }))

const { Home } = await import('./Home')

const PAUSED: SubscriptionState = {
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
    periodEnd: '2026-12-27T18:17:53Z',
    card: { brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
    nextInvoice: null,
    openInvoice: null,
    hasPaymentMethod: true,
    cancelAtPeriodEnd: false,
    paused: true,
    cancelPhase: 'paid',
    retentionOffer: null,
    business: { name: null, country: null, taxId: null },
}

const DATA: TilesData = {
    credit: { status: 'loading' } as unknown as TilesData['credit'],
    invoices: [],
    referrals: { overview: null, error: null, retry: () => {} },
    apps: [],
    appSlots: {},
    trialEndsAt: null,
    trialDaysLeft: null,
}

const STARTS = '2026-12-27T18:17:53Z'
const ENDS = '2027-01-27T17:17:53Z'
const day = (date: string) => billingDate(date, 'en')
const home = (state: SubscriptionState) => renderToStaticMarkup(createElement(Home, { state, data: DATA, go: () => {}, onDone: () => {}, onChanged: async () => {} }))

beforeEach(() => {
    session.workspace = { pause_starts_at: STARTS, pause_ends_at: ENDS }
})

describe('the Billing home of a plan with a pause', () => {
    it('shows the dates of a pause that has not started, with the way to lift it', () => {
        const html = home(PAUSED)
        expect(html).toContain(`Paused from ${day(STARTS)} to ${day(ENDS)}`)
        expect(html).toMatch(/>Resume now<\/button>/)
        expect(html).toContain(`renews ${day(ENDS)}`)
    })

    it('says nothing of a pause on a plan without one, nor on one set to end', () => {
        session.workspace = {}
        expect(home({ ...PAUSED, paused: false })).not.toContain('Paused from')

        session.workspace = { pause_starts_at: STARTS, pause_ends_at: ENDS }
        const ending = home({ ...PAUSED, cancelAtPeriodEnd: true })
        expect(ending).not.toContain('Paused from')
        expect(ending).toMatch(/>Resume Pro<\/button>/)
    })
})
