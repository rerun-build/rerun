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

// The accounts a coworker may act with: one being signed in is not one yet. A coworker's Slack app is
// its own, never another's to borrow.
export function lendableAccounts(view: PaidAppView): PaidAppConnection[] {
    if (view.app === 'slack') return []
    return view.connections.filter(connection => connection.status !== 'connecting')
}

export function holds(connection: PaidAppConnection, agentId: string): boolean {
    return connection.agents.some(agent => agent.id === agentId)
}

// Slack Pro: the coworker is in the customer's Slack, or waits for it to be allowed in.
export function slackConnectionOf(view: PaidAppView, agentId: string): PaidAppConnection | null {
    return view.connections.find(connection => holds(connection, agentId)) ?? null
}

// A LinkedIn code is typed by the person; an approval in the LinkedIn app and a WhatsApp number being
// linked are only seen by asking the hub every few seconds.
export function waitsOnThePhone(app: PaidAppSlug, checkpointType: string): boolean {
    return app === 'whatsapp' || checkpointType === 'app_approval'
}
