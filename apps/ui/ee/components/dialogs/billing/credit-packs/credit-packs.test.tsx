// @vitest-environment happy-dom
import { CREDIT_PACK_OFFERS_USD, MAX_CREDIT_PACKS_PER_PURCHASE } from '@rerun/contracts'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SavedCard } from '@/ee/services/billing'

const LINK: SavedCard = { kind: 'link', email: 'ada@example.com' }
const CARD: SavedCard = { kind: 'card', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030 }

const mocks = vi.hoisted(() => ({
    quoteCreditPacksAction: vi.fn(),
    runCreditPurchase: vi.fn(),
    assign: vi.fn(),
}))

vi.mock('@/ee/actions/billing.actions', () => ({ quoteCreditPacksAction: mocks.quoteCreditPacksAction }))
vi.mock('@/ee/lib/billing/plan-payment', () => ({ runCreditPurchase: mocks.runCreditPurchase }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: null }) }))

const { CreditPane } = await import('../CreditPane')
const { CreditsPanel } = await import('../tiles/CreditsPanels')
const { packsOfUsd } = await import('./shared')

let root: Root
let host: HTMLElement
const onDone = vi.fn()

function quotes(card: SavedCard | null, taxRate = 0, charged = !!card) {
    return async (packsList: number[]) => ({ ok: true, quotes: packsList.map(packs => ({ dueTodayCents: Math.round(packs * 1000 * (1 + taxRate)), taxCents: Math.round(packs * 1000 * taxRate), taxIncluded: charged, card })) })
}

async function draw() {
    await act(async () => root.render(createElement(CreditPane, { onDone })))
    await act(async () => {})
}

function payButton(price: string): HTMLButtonElement {
    const found = [...document.body.querySelectorAll('button')].find(element => element.textContent?.trim() === `Pay ${price}`)
    if (!found) throw new Error(`no button Pay ${price} in ${[...document.body.querySelectorAll('button')].map(element => element.textContent).join(' | ')}`)
    return found
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    vi.stubGlobal('location', { ...window.location, assign: mocks.assign })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
})

afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
})

describe('credit packs', () => {
    it('sells only whole packs, within one purchase', () => {
        for (const amount of CREDIT_PACK_OFFERS_USD) {
            expect(Number.isInteger(packsOfUsd(amount))).toBe(true)
            expect(packsOfUsd(amount)).toBeLessThanOrEqual(MAX_CREDIT_PACKS_PER_PURCHASE)
        }
    })

    it('quotes every pack once and sends a workspace without a card to Stripe for the amount it picked', async () => {
        mocks.quoteCreditPacksAction.mockImplementation(quotes(null))
        mocks.runCreditPurchase.mockResolvedValue({ ok: true, kind: 'checkout', url: 'https://checkout.stripe.test/cs_1' })
        await draw()

        expect(mocks.quoteCreditPacksAction).toHaveBeenCalledTimes(1)
        expect(mocks.quoteCreditPacksAction).toHaveBeenCalledWith([1, 2, 5, 10, 20, 50], 'usd')
        for (const price of ['$10', '$20', '$50', '$100', '$200', '$500']) expect(payButton(price).disabled).toBe(false)
        expect(document.body.textContent).toContain('Most popular')

        await act(async () => payButton('$50').click())
        expect(mocks.runCreditPurchase).toHaveBeenCalledWith(5, 'usd')
        expect(mocks.assign).toHaveBeenCalledWith('https://checkout.stripe.test/cs_1')
        expect(onDone).not.toHaveBeenCalled()
    })

    it('shows what the card on file pays, tax included, and charges it once the terms are accepted', async () => {
        mocks.quoteCreditPacksAction.mockImplementation(quotes(CARD, 0.2))
        mocks.runCreditPurchase.mockResolvedValue({ ok: true, kind: 'paid' })
        await draw()

        const pay = payButton('$60')
        expect(pay.disabled).toBe(true)
        await act(async () => (document.body.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
        expect(payButton('$60').disabled).toBe(false)

        await act(async () => payButton('$60').click())
        expect(mocks.runCreditPurchase).toHaveBeenCalledWith(5, 'usd')
        expect(onDone).toHaveBeenCalledWith({ title: expect.any(String), body: expect.stringContaining('5,000') })
        expect(payButton('$12').disabled).toBe(true)
    })

    // RER-2162: Link was read as no card, so the pack was charged in one click without the terms.
    it('asks for the terms before charging Link, and names it', async () => {
        mocks.quoteCreditPacksAction.mockImplementation(quotes(LINK))
        mocks.runCreditPurchase.mockResolvedValue({ ok: true, kind: 'paid' })
        await draw()
        expect(document.body.textContent).toContain('Link')
        expect(document.body.textContent).toContain('ada@example.com')
        expect(payButton('$50').disabled).toBe(true)

        await act(async () => (document.body.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
        await act(async () => payButton('$50').click())
        expect(mocks.runCreditPurchase).toHaveBeenCalledWith(5, 'usd')
    })

    it('asks for the terms whenever the server charges at once, even on something it cannot name', async () => {
        mocks.quoteCreditPacksAction.mockImplementation(quotes(null, 0, true))
        await draw()
        expect(document.body.querySelector('[role="checkbox"]')).not.toBeNull()
        expect(payButton('$50').disabled).toBe(true)
    })

    it('asks for the terms above the packs', async () => {
        mocks.quoteCreditPacksAction.mockImplementation(quotes(CARD))
        await draw()
        const consent = document.body.querySelector('[role="checkbox"]')!
        expect(consent.compareDocumentPosition(payButton('$10')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it('quotes nothing during the trial, which sells no pack', async () => {
        const credit = { balance: null, resetsOn: null, paused: false } as never
        await act(async () => root.render(createElement(CreditsPanel, { state: { status: 'trialing', cancelAtPeriodEnd: false, card: CARD }, data: { credit }, go: vi.fn(), onDone })))
        expect(mocks.quoteCreditPacksAction).not.toHaveBeenCalled()
    })

    it('falls back on the list prices when the quote fails, and still asks for the terms', async () => {
        mocks.quoteCreditPacksAction.mockResolvedValue({ ok: false, error: 'boom' })
        await draw()
        expect(payButton('$100').disabled).toBe(true)
        expect(document.body.querySelector('[role="checkbox"]')).not.toBeNull()
    })
})
