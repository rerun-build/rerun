import { PAID_APP_SLUGS, type PaidAppConnection, type PaidAppSlug, type PaidAppView } from '@rerun/contracts'
import type { Href } from 'expo-router'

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

// The store's sheet for one more account: it opens on the level above the one the workspace holds.
export function slotPurchase(app: PaidAppSlug): Href {
    return { pathname: '/purchase', params: { kind: 'slot', app } }
}

// The paid app's own screen, for one coworker when `agentId` names it, with the catalog's logo.
export function paidAppScreen(app: PaidAppSlug, { agentId = null, icon = null }: { agentId?: string | null; icon?: string | null } = {}): Href {
    return { pathname: '/paid-app', params: { app, ...(agentId ? { agent: agentId } : {}), ...(icon ? { icon } : {}) } }
}

export const isPaidAppSlug = (value: string | undefined): value is PaidAppSlug => (PAID_APP_SLUGS as readonly (string | undefined)[]).includes(value)

// Slack Pro and Telegram Pro: the account is the coworker itself (its Slack app, its bot), never
// another's to borrow.
export const isCoworkerApp = (app: PaidAppSlug): boolean => app === 'slack' || app === 'telegram'

// The accounts a coworker may act with: one being signed in is not one yet.
export function lendableAccounts(view: PaidAppView): PaidAppConnection[] {
    if (isCoworkerApp(view.app)) return []
    return view.connections.filter(connection => connection.status !== 'connecting')
}

export function holds(connection: PaidAppConnection, agentId: string): boolean {
    return connection.agents.some(agent => agent.id === agentId)
}

// The coworker's own account of Slack Pro or Telegram Pro: connected, waiting, or to set up again.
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
