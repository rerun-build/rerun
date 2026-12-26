import type { PaidAppView } from '@rerun/contracts'

import { coworkerConnectionOf, holds, lendableAccounts, nextStep, paidAppScreen, slotPurchase, telegramBotLink, waitsOnThePhone } from './paid-app-model'

const view = (over: Partial<PaidAppView> = {}): PaidAppView => ({
    app: 'linkedin',
    name: 'LinkedIn Pro',
    subscribed: true,
    managed: false,
    paused: false,
    allowance: 'free_slot',
    trialEndsAt: null,
    canConnect: true,
    connections: [
        { id: 'c1', label: 'Ada Lovelace', status: 'connected', agents: [{ id: 'a1', name: 'Scout' }] },
        { id: 'c2', label: null, status: 'connecting', agents: [] },
    ],
    slack: null,
    ...over,
})

describe('what a paid app offers next', () => {
    it('connects into a free slot, a trial slot or the subscriber trial', () => {
        expect(nextStep(view())).toBe('connect')
        expect(nextStep(view({ allowance: 'workspace_trial_slot' }))).toBe('connect')
        expect(nextStep(view({ allowance: 'subscriber_trial' }))).toBe('connect')
    })

    it('sends a full workspace to the store, and says so where nothing can be bought', () => {
        expect(nextStep(view({ allowance: 'buy_slot' }))).toBe('buy')
        expect(nextStep(view({ allowance: 'buy_slot', managed: true }))).toBe('managedFull')
    })

    it('asks for the plan first, an admin for a member, and nothing of a paused workspace', () => {
        expect(nextStep(view({ subscribed: false }))).toBe('subscribe')
        expect(nextStep(view({ canConnect: false }))).toBe('askAdmin')
        expect(nextStep(view({ paused: true, subscribed: false }))).toBe('paused')
    })
})

describe('the accounts a coworker may act with', () => {
    it('leaves out the one being signed in, every Slack app and every Telegram bot', () => {
        expect(lendableAccounts(view()).map(connection => connection.id)).toEqual(['c1'])
        expect(lendableAccounts(view({ app: 'slack' }))).toEqual([])
        expect(lendableAccounts(view({ app: 'telegram' }))).toEqual([])
        expect(holds(view().connections[0], 'a1')).toBe(true)
    })

    it("finds the coworker's own bot, and the chat it opens in Telegram", () => {
        expect(coworkerConnectionOf(view({ app: 'telegram' }), 'a1')?.id).toBe('c1')
        expect(coworkerConnectionOf(view({ app: 'telegram' }), 'nobody')).toBeNull()
        expect(telegramBotLink('@lea_octo_bot')).toBe('https://t.me/lea_octo_bot')
        expect(telegramBotLink(null)).toBeNull()
    })
})

describe('the screens it opens', () => {
    it('names the app on the store sheet and on its own screen', () => {
        expect(slotPurchase('whatsapp')).toEqual({ pathname: '/purchase', params: { kind: 'slot', app: 'whatsapp' } })
        expect(paidAppScreen('slack', { agentId: 'a1', icon: '/services/slack.svg' })).toEqual({ pathname: '/paid-app', params: { app: 'slack', agent: 'a1', icon: '/services/slack.svg' } })
        expect(paidAppScreen('linkedin')).toEqual({ pathname: '/paid-app', params: { app: 'linkedin' } })
    })

    it('asks the hub on its own for a WhatsApp link and a LinkedIn approval, never for a typed code', () => {
        expect(waitsOnThePhone('whatsapp', 'code')).toBe(true)
        expect(waitsOnThePhone('linkedin', 'app_approval')).toBe(true)
        expect(waitsOnThePhone('linkedin', 'email')).toBe(false)
    })
})
