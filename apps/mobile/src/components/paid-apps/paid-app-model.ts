import { isStoreProvider, PAID_APP_SLUGS, type PaidAppConnection, type PaidAppSlug, type PaidAppView, type SlotAppSlug, type StoreBilling, type StoreSlotKind } from '@rerun/contracts'
import type { Href } from 'expo-router'

import { sellsKind, sheetSellsMore } from '@/store/offers'

// What the main button of a paid app does: connect an account into the slot waiting for it, buy one in
// the store, take the plan first, or nothing (a member who does not connect, a paused machine, an
// organization that gave every account it pays for).
export type PaidAppStep = 'connect' | 'buy' | 'subscribe' | 'askAdmin' | 'paused' | 'managedFull'

export function nextStep(view: PaidAppView): PaidAppStep {
    if (view.paused) return 'paused'
    if (!view.subscribed) return 'subscribe'
    if (!view.canConnect) return 'askAdmin'
    if (view.allowance !== 'buy_slot') return 'connect'
    return view.managed ? 'managedFull' : 'buy'
}

// Where a workspace whose accounts are all taken gets one more: this phone's store, the web, an admin of
// billing, or nowhere on a plan a store bills (the web adds none to it) once this phone's store has no more
// to sell: its top level is held, or it does not sell the app here.
// Null while the hub has not said what the store sells.
export type SlotOffer = 'store' | 'web' | 'askAdminToBuy' | 'managedFull'

export function slotOffer(app: SlotAppSlug, billing: StoreBilling | null, { failed, canBuy }: { failed: boolean; canBuy: boolean }): SlotOffer | null {
    if (!canBuy) return 'askAdminToBuy'
    if (!billing) return failed ? 'web' : null
    const kind: StoreSlotKind = `${app}_slot`
    if (sellsKind(billing, kind) && sheetSellsMore({ kind: 'slot', app: kind }, billing)) return 'store'
    return isStoreProvider(billing.plan.billedBy) ? 'managedFull' : 'web'
}

// The store's sheet for one more account: it opens on the level above the one the workspace holds.
export function slotPurchase(app: SlotAppSlug): Href {
    return { pathname: '/purchase', params: { kind: 'slot', app } }
}

// The paid app's own screen, for one coworker when `agentId` names it, with the catalog's logo. Teams is set
// up on its add-on page: one sign-in for the organization, then a switch per coworker.
export function paidAppScreen(app: PaidAppSlug, { agentId = null, icon = null }: { agentId?: string | null; icon?: string | null } = {}): Href {
    if (app === 'teams') return { pathname: '/settings/add-ons/[slug]', params: { slug: 'teams' } }
    return { pathname: '/paid-app', params: { app, ...(agentId ? { agent: agentId } : {}), ...(icon ? { icon } : {}) } }
}

export const isPaidAppSlug = (value: string | undefined): value is PaidAppSlug => (PAID_APP_SLUGS as readonly (string | undefined)[]).includes(value)

// Slack, Teams and Telegram: the account is the coworker itself (its app, its bot), never
// another's to borrow.
export const isCoworkerApp = (app: PaidAppSlug): boolean => app === 'slack' || app === 'teams' || app === 'telegram'

// The accounts a coworker may act with: one being signed in is not one yet.
export function lendableAccounts(view: PaidAppView): PaidAppConnection[] {
    if (isCoworkerApp(view.app)) return []
    return view.connections.filter(connection => connection.status !== 'connecting')
}

export function holds(connection: PaidAppConnection, agentId: string): boolean {
    return connection.agents.some(agent => agent.id === agentId)
}

// The coworker's own account of Slack or Telegram: connected, waiting, or to set up again.
export function coworkerConnectionOf(view: PaidAppView, agentId: string): PaidAppConnection | null {
    return view.connections.find(connection => holds(connection, agentId)) ?? null
}

// The bot's chat in Telegram, from the label the hub gives it (@username).
export function telegramBotLink(label: string | null): string | null {
    const username = label?.replace(/^@/, '').trim()
    return username ? `https://t.me/${username}` : null
}

// A LinkedIn code is typed by the person; an approval in the LinkedIn app and a WhatsApp number being
// linked are only seen by asking the hub every few seconds.
export function waitsOnThePhone(app: PaidAppSlug, checkpointType: string): boolean {
    return app === 'whatsapp' || checkpointType === 'app_approval'
}
