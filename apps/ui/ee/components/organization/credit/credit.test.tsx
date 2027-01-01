// @vitest-environment happy-dom
import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { act, type ReactNode } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { button, buttons, clear, click, container, item, lastButton, menu, noop, ok, reasonOf, render, submit, type } from '@/ee/test/console-dom'

import type { ConsoleRefusal, ConsoleWorkspace, ConsoleWorkspaceStatus, CreditMovement } from '../types'
import { CreditView } from './CreditView'

// NumberFlow draws through a custom element happy-dom cannot run.
vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))

type View = Parameters<typeof CreditView>[0]

const client = (name: string, credits: number, status: ConsoleWorkspaceStatus = 'active', overrides: Partial<ConsoleWorkspace> = {}): ConsoleWorkspace => ({ id: 1, name: `Client ${name}`, iconUrl: null, status, memberCount: 2, coworkerCount: 1, coworkers: [{ id: 'c1', name: 'Nova', look: null, status: 'idle' }], pendingAdmin: null, creditMicros: credits * MICROS_PER_CREDIT, creditGiven: true, spentPerDayMicros: 0, machine: 'running', diskPercent: null, lastActivityAt: null, ...overrides })
const perDay = (credits: number) => ({ spentPerDayMicros: credits * MICROS_PER_CREDIT })
const two = [client('a', 40, 'active', { id: 1 }), client('b', 0, 'outOfCredit', { id: 2 })]

const onGive = vi.fn<View['onGive']>()
const onTakeBack = vi.fn<View['onTakeBack']>()
const onBuy = vi.fn<NonNullable<View['onBuy']>>()
beforeEach(() => {
    onGive.mockReset().mockResolvedValue(new Map())
    onTakeBack.mockReset().mockImplementation(ok)
    onBuy.mockReset().mockResolvedValue({ ok: true })
})

const view = (reserve: number, workspaces: ConsoleWorkspace[], props: Partial<View> = {}): ReactNode => (
    <CreditView reserveMicros={reserve * MICROS_PER_CREDIT} workspaces={workspaces} movements={[]} hasMore={false} loadingMore={false} color="#4d34f7" block={null} planBlock={null} canBuy onLoadMore={noop} onGive={onGive} onTakeBack={onTakeBack} {...props} />
)
const cards = () => [...container.querySelectorAll('article')]
const names = () => cards().map(card => card.querySelector('h2')!.textContent)
const card = (name: string) => cards().find(candidate => candidate.querySelector('h2')!.textContent === `Client ${name}`)!
const addTo = (name: string) => click([...card(name).querySelectorAll('button')].find(({ textContent }) => textContent === 'Add credits')!)
const offers = (name: string) => buttons().some(({ textContent }) => textContent?.trim() === name)
const dialog = () => document.querySelector('[role="dialog"]')
const link = (name: string) => [...container.querySelectorAll('a')].find(({ textContent }) => textContent === name)

describe('the clients', () => {
    it('come with who needs credits first, without what is put away', async () => {
        await render(view(10, [client('own', 0, 'active', { id: 1, creditGiven: false }), client('unused', 40, 'active', { id: 2 }), client('long', 400, 'active', { id: 3, ...perDay(1) }), client('low', 40, 'active', { id: 4, ...perDay(8) }), client('out', 0, 'outOfCredit', { id: 5 }), client('gone', 40, 'archived', { id: 6 })]))
        expect(names()).toEqual(['Client out', 'Client low', 'Client long', 'Client unused', 'Client own'])
        expect(card('out').textContent).toContain('Out of credits, coworkers are paused')
        expect(card('low').textContent).toContain('40 credits · Runs out in 5 days')
        expect(card('long').textContent).toContain('400 credits · Lasts months')
        expect(card('unused').textContent).toContain('40 credits · Nothing spent yet')
        expect(card('own').textContent).toContain('Runs on their own AI · no credits given')
    })

    it('are found by their name and by what they need', async () => {
        await render(view(10, two))
        const filter = (name: string) => click([...container.querySelectorAll<HTMLElement>('[role="radio"]')].find(({ textContent }) => textContent?.startsWith(name))!)
        await filter('Needs credits')
        await vi.waitFor(() => expect(names()).toEqual(['Client b']))
        await filter('All')
        await type('input[type="search"]', 'client a')
        await vi.waitFor(() => expect(names()).toEqual(['Client a']))
        await type('input[type="search"]', 'zzz')
        expect(container.textContent).toContain('No client matches “zzz”.')
    })

    it('unfold twelve at a time', async () => {
        await render(view(10, Array.from({ length: 30 }, (_, index) => client(String(index), 5, 'active', { id: index + 1 }))))
        expect(cards()).toHaveLength(12)
        await click(button('Show more'))
        expect(cards()).toHaveLength(24)
        await click(button('Show more'))
        expect(cards()).toHaveLength(30)
        expect(offers('Show more')).toBe(false)
    })

    it('get credits from their card', async () => {
        await render(view(500, two))
        await addTo('b')
        await type('#credit-amount', '120')
        expect(dialog()!.textContent).toContain('500 → 380')
        await submit()
        expect(onGive).toHaveBeenCalledExactlyOnceWith([{ workspaceId: 2, credits: 120, requestId: expect.any(String) }])
        expect(dialog()).toBeNull()
    })

    it('say why a gift did not go through, the dialog still open', async () => {
        onGive.mockResolvedValue(new Map([[2, { ok: false, code: 'workspaceArchived' } satisfies ConsoleRefusal]]))
        await render(view(500, two))
        await addTo('b')
        await type('#credit-amount', '120')
        await submit()
        expect(dialog()!.textContent).toContain('This workspace is archived.')
    })

    it('say they are not ready instead of taking credits', async () => {
        await render(view(500, [client('a', 5, 'restoring')]))
        await addTo('a')
        expect(dialog()).toBeNull()
        expect(card('a').querySelector('[role="status"]')!.textContent).toContain('Restoring')
    })

    it('give credits back from their menu, when they have some', async () => {
        await render(view(10, two))
        await menu('More for Client b')
        expect(() => item('Take back credits')).toThrow()
        expect(item('See details').getAttribute('href')).toBe('/organization/workspaces/2')
        await clear()
        await render(view(10, [two[0]]))
        await menu('More for Client a')
        await click(item('Take back credits'))
        await type('#credit-amount', '15')
        await submit()
        expect(onTakeBack).toHaveBeenCalledExactlyOnceWith({ workspaceId: 1, credits: 15, requestId: expect.any(String) })
    })
})

describe('giving to several clients', () => {
    const field = (name: string) => `input[aria-label="Credits for Client ${name}"]`
    const amount = (name: string) => document.querySelector<HTMLInputElement>(field(name))!.value
    const open = async (reserve: number, workspaces = two, props: Partial<View> = {}) => {
        await render(view(reserve, workspaces, props))
        await menu('More')
        await click(item('Give to several clients'))
    }

    it('sends one request each, never more than the reserve', async () => {
        await open(500)
        await type(field('a'), '120')
        await type(field('b'), '1000')
        expect(dialog()!.textContent).toContain('More than the reserve')
        await submit()
        expect(onGive).not.toHaveBeenCalled()
        await type(field('b'), '30')
        expect(dialog()!.textContent).toContain('350 left in reserve')
        await submit()
        const [[transfers]] = onGive.mock.calls
        expect(transfers).toEqual([
            { workspaceId: 2, credits: 30, requestId: expect.any(String) },
            { workspaceId: 1, credits: 120, requestId: expect.any(String) },
        ])
        expect(transfers[0].requestId).not.toBe(transfers[1].requestId)
        expect(dialog()).toBeNull()
    })

    it('keeps the amount, the reason and the request of the one that did not go through', async () => {
        onGive.mockResolvedValueOnce(new Map([[1, { ok: false, code: 'workspaceArchived' } satisfies ConsoleRefusal]]))
        await open(500)
        await type(field('a'), '120')
        await type(field('b'), '30')
        await submit()
        expect([amount('a'), amount('b')]).toEqual(['120', ''])
        expect(dialog()!.textContent).toContain('This workspace is archived.')
        await submit()
        const [first, second] = onGive.mock.calls.map(([transfers]) => transfers.find(({ workspaceId }) => workspaceId === 1)!.requestId)
        expect(second).toBe(first)
        expect(onGive.mock.calls[1][0]).toHaveLength(1)
    })

    it('sends once on a double submit', async () => {
        let finish: () => void = noop
        onGive.mockReturnValue(new Promise(resolve => (finish = () => resolve(new Map()))))
        await open(500)
        await type(field('a'), '1')
        await submit()
        await submit()
        expect(onGive).toHaveBeenCalledTimes(1)
        await act(async () => finish())
    })

    it('clears what was typed', async () => {
        await open(500)
        await type(field('a'), '5')
        await click(button('Clear'))
        expect(amount('a')).toBe('')
    })

    it('takes no amount for a client that is not ready', async () => {
        await open(500, [two[0], client('c', 5, 'restoring', { id: 3 })])
        expect(document.querySelector(field('c'))).toBeNull()
        expect(dialog()!.textContent).toContain('Restoring')
    })
})

describe('the page', () => {
    it('takes back from an archived client too', async () => {
        await render(view(10, [client('gone', 40, 'archived')]))
        await menu('More')
        expect(() => item('Give to several clients')).toThrow()
        await click(item('Take back credits'))
        expect(dialog()!.textContent).toContain('Take credits back')
    })

    it('asks for a first client before anything else', async () => {
        await render(view(0, [], { onBuy }))
        expect(container.textContent).toContain('Set up your first client')
        expect(link('Create test client')?.getAttribute('href')).toBe('/organization/workspaces/new')
        expect(container.querySelector('dl')).toBeNull()
    })

    it('unfolds the movements it has, then asks for the older ones', async () => {
        const onLoadMore = vi.fn()
        const movements = Array.from({ length: 15 }, (_, index): CreditMovement => ({ id: String(index), kind: 'purchase', micros: MICROS_PER_CREDIT, workspaceName: null, actorName: null, note: null, reversed: false, reversalOf: null, createdAt: '2026-11-01T00:00:00Z' }))
        await render(view(10, two, { movements, hasMore: true, onLoadMore }))
        expect(container.querySelectorAll('time')).toHaveLength(10)
        await click(button('Show more'))
        expect(container.querySelectorAll('time')).toHaveLength(15)
        expect(onLoadMore).toHaveBeenCalledTimes(1)
    })
})

describe('buying credits', () => {
    const choice = (title: string) => [...document.querySelectorAll<HTMLElement>('[role="button"][aria-pressed]')].find(candidate => candidate.textContent?.startsWith(title))!
    const one = [two[0]]

    it('is the task of an empty reserve, and a button once it holds some', async () => {
        await render(view(0, two, { onBuy }))
        expect(container.textContent).toContain('Client b’s coworkers are paused.')
        expect(buttons().filter(({ textContent }) => textContent === 'Buy credits')).toHaveLength(1)
        await render(view(500, two, { onBuy }))
        expect(container.textContent).not.toContain('Your reserve is empty')
        expect(offers('Buy credits')).toBe(true)
    })

    it('opens on $100 and pays the pack picked on Stripe', async () => {
        await render(view(0, one, { onBuy }))
        await click(button('Buy credits'))
        expect(dialog()!.textContent).toContain('They go to your reserve, then you hand them out.')
        expect(dialog()!.textContent).toContain('Due today, taxes excluded')
        expect(choice('$100').getAttribute('aria-pressed')).toBe('true')
        expect(dialog()!.textContent).toContain('10,000 credits')
        await click(choice('$250'))
        expect(dialog()!.textContent).toContain('25,000 credits')
        await click(lastButton('Pay $250 on Stripe'))
        expect(onBuy).toHaveBeenCalledWith(250, 'usd')
    })

    it('takes another amount between $20 and $10,000', async () => {
        await render(view(0, one, { onBuy }))
        await click(button('Buy credits'))
        await click(choice('Other'))
        expect(lastButton('Pay $20 on Stripe').disabled).toBe(false)
        await type('input[aria-label="Amount in dollars"]', '5')
        expect(await reasonOf(lastButton('Pay $5 on Stripe'))).toBe('At least $20')
        await type('input[aria-label="Amount in dollars"]', '20000')
        expect(await reasonOf(lastButton('Pay $20,000 on Stripe'))).toBe('At most $10,000')
        await type('input[aria-label="Amount in dollars"]', '75')
        await click(lastButton('Pay $75 on Stripe'))
        expect(onBuy).toHaveBeenCalledWith(75, 'usd')
    })

    it('keeps the dialog when Stripe could not be reached', async () => {
        onBuy.mockResolvedValue({ ok: false, error: 'Stripe is down' })
        await render(view(0, one, { onBuy }))
        await click(button('Buy credits'))
        await click(lastButton('Pay $100 on Stripe'))
        expect(lastButton('Pay $100 on Stripe').disabled).toBe(false)
    })

    it('opens for the client whose card asked for credits', async () => {
        await render(view(0, two, { onBuy }))
        await addTo('b')
        expect(dialog()!.textContent).toContain('Buy credits to give some to Client b.')
    })

    it('is not offered where nothing is sold: the card says the reserve is empty', async () => {
        await render(view(0, two))
        expect(offers('Buy credits')).toBe(false)
        await addTo('b')
        expect(dialog()).toBeNull()
        expect(card('b').querySelector('[role="status"]')!.textContent).toBe('The reserve is empty')
    })
})

describe('before the plan', () => {
    it('shows the way to the first client when the trial has not started', async () => {
        await render(view(0, [], { onBuy, canBuy: false }))
        expect(container.textContent).toContain('charge nothing for')
        await click(button('Buy credits'))
        expect(dialog()).toBeNull()
        expect(container.querySelector('[role="status"]')!.textContent).toContain('Your free trial starts with your first client.')
    })

    it('says when credits open during the trial, and how to start now', async () => {
        await render(view(0, [client('a', 0, 'active', { creditGiven: false })], { onBuy, canBuy: false, trialEndsAt: '2027-01-05T12:00:00Z' }))
        expect(container.textContent).toContain('Credits start with your plan')
        expect(container.textContent).toContain('Jan 5, 2027')
        expect(link('Start my plan now')?.getAttribute('href')).toBe('/organization/billing')
        expect(cards()).toHaveLength(0)
        await click(button('Buy credits'))
        expect(dialog()).toBeNull()
        expect(container.querySelector('[role="status"]')!.textContent).toContain('Rerun credits open when your plan starts.')
    })
})
