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
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('@/hooks/useWorkspaceAccess', () => ({ useWorkspaceAccess: () => ({ access: 'live' }) }))
vi.mock('@/ee/actions/billing.actions', () => ({ changePlanCurrencyAction: vi.fn(), resumeSubscriptionAction: vi.fn(), resumePausedSubscriptionAction: vi.fn() }))
vi.mock('./CreditsPanels', () => ({ creditsLeftOf: () => ({ left: 100, whole: 100 }), creditsPercent: () => 100 }))
vi.mock('./MachineUsage', () => ({ MachineUsage: () => null }))

const { Home } = await import('./Home')

const PAUSED: SubscriptionState = {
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
    periodEnd: '2026-12-27T18:17:53Z',
    card: { kind: 'card', brand: 'visa', last4: '4242', expMonth: 4, expYear: 2030 },
    nextInvoice: null,
    openInvoice: null,
    hasPaymentMethod: true,
    cancelAtPeriodEnd: false,
    paused: true,
    cancelPhase: 'paid',
    retentionOffer: null,
    partnerOffer: null,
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
        expect(html).toContain(`On ${day(ENDS)}`)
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

describe('the Billing home of a plan paid with Link (RER-2162)', () => {
    const LINK: SubscriptionState = { ...PAUSED, paused: false, card: { kind: 'link', email: 'ada@example.com' } }

    beforeEach(() => {
        session.workspace = {}
    })

    it('names Link on the next invoice and on the Payment tile', () => {
        const html = home(LINK)
        expect(html).toContain(`On ${day('2026-12-27T18:17:53Z')}, with Link`)
        expect(html).toContain('ada@example.com')
        expect(html).not.toContain('No card yet')
    })

    it('says when Link was declined', () => {
        const html = home({ ...LINK, status: 'past_due', openInvoice: { id: 'in_1', createdAt: '2026-12-27T18:17:53Z', amountCents: 2900, currency: 'usd' } as SubscriptionState['openInvoice'] })
        expect(html).toContain(`Declined on ${day('2026-12-27T18:17:53Z')}`)
    })
})

// RER-1482: a JoinSecret buyer read "$29 a month · renews Jan 19" a month after paying $9 for three
// months, while the January and February renewals cost nothing.
describe('the Billing home of a plan under a partner offer', () => {
    const OFFER: SubscriptionState = { ...PAUSED, paused: false, periodEnd: '2027-01-19T18:28:15Z', partnerOffer: { name: 'JoinSecret', endsAt: '2027-03-19T18:28:15Z' } }

    beforeEach(() => {
        session.workspace = {}
    })

    it('says until when the offer covers the plan, then its price', () => {
        const html = home(OFFER)
        expect(html).toContain(`JoinSecret offer until ${day('2027-03-19T18:28:15Z')}, then $29 a month`)
        expect(html).toContain(`On ${day('2027-03-19T18:28:15Z')}`)
        expect(html).not.toContain(day('2027-01-19T18:28:15Z'))
    })

    it('keeps the renewal of a plan without an offer, and the end of a plan set to end', () => {
        expect(home({ ...OFFER, partnerOffer: null })).toContain(`On ${day('2027-01-19T18:28:15Z')}`)
        expect(home({ ...OFFER, cancelAtPeriodEnd: true })).toContain(`The plan ends on ${day('2027-01-19T18:28:15Z')}`)
    })
})

// The sheet said "Next invoice · Total a month $29" on a plan Stripe was about to charge $34.80 with its
// VAT, and kept listing the lines of a plan set to end.
describe('the next invoice on the plan band', () => {
    const ACTIVE: SubscriptionState = { ...PAUSED, paused: false, periodEnd: '2027-01-19T18:28:15Z' }

    beforeEach(() => {
        session.workspace = {}
    })

    it('totals what Stripe will charge, its tax as a line of its own', () => {
        const html = home({ ...ACTIVE, nextInvoice: { at: '2027-01-19T18:28:15Z', amountCents: 3480 } })
        expect(html).toContain('Tax and credits')
        expect(html).toContain('$5.80')
        expect(html).toContain('$34.80')
    })

    it('bills the interval a switch sets for the renewal', () => {
        const html = home({ ...ACTIVE, pendingSwitch: { at: '2027-01-19T18:28:15Z', selection: { quantities: ACTIVE.quantities, interval: 'yearly', machineSize: 'small' } } })
        expect(html).toContain('Total a year')
    })

    it('lists nothing more on a plan set to end', () => {
        const html = home({ ...ACTIVE, cancelAtPeriodEnd: true })
        expect(html).not.toContain('Total a month')
        expect(html).toContain(`The plan ends on ${day('2027-01-19T18:28:15Z')}`)
    })
})
