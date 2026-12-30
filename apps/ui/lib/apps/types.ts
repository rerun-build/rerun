import { PAID_APP_SLUGS, type AddonKey } from '@rerun/contracts'
import type { LinkupLinkCode } from './linkup/client'
import type { ConnectAllowance } from './slots'

// Paid apps follow the workspace the way a Shopify app follows its store: frozen while the box is
// archived, uninstalled once the box is gone for good.
export type AppStatus = 'active' | 'frozen' | 'uninstalled'

export type AppConnectionStatus = 'connecting' | 'connected' | 'needs_reconnect' | 'paused' | 'deleted'

export const APP_SLUGS = PAID_APP_SLUGS

export type AppSlug = (typeof APP_SLUGS)[number]

export const APP_ADDON_KEYS: Record<AppSlug, AddonKey> = { linkedin: 'linkedin_slot', whatsapp: 'whatsapp_slot', slack: 'slack_slot', telegram: 'telegram_slot' }

// The paid apps an organization may hand its client workspaces. It gives each one a number of slots
// (accounts, or coworkers in the client's Slack) from its console, held in `workspace_apps.slots` and
// billed to the organization.
export const ORGANIZATION_APP_SLUGS = ['whatsapp', 'linkedin', 'slack', 'telegram'] as const satisfies readonly AppSlug[]

export type OrganizationAppSlug = (typeof ORGANIZATION_APP_SLUGS)[number]

// The apps whose account is one coworker's own rather than lent to several: a Slack app or a Telegram
// bot under the coworker's name, which goes when the coworker goes.
export const COWORKER_APP_SLUGS = ['slack', 'telegram'] as const satisfies readonly AppSlug[]

export type CoworkerAppSlug = (typeof COWORKER_APP_SLUGS)[number]

export function isCoworkerAppSlug(slug: AppSlug): slug is CoworkerAppSlug {
    return (COWORKER_APP_SLUGS as readonly AppSlug[]).includes(slug)
}

export function isOrganizationAppSlug(slug: AppSlug): slug is OrganizationAppSlug {
    return (ORGANIZATION_APP_SLUGS as readonly AppSlug[]).includes(slug)
}

export function isAppSlug(value: string | null | undefined): value is AppSlug {
    return !!value && (APP_SLUGS as readonly string[]).includes(value)
}

// The way back from the Checkout of a lifetime workspace's first slot: `?app=<slug>` reopens the app,
// `slots_session` is the session to settle without waiting for the webhook.
export const PAID_APP_PARAM = 'app'
export const SLOTS_CHECKOUT_PARAM = 'slots_session'
// How long the "Add to Slack" link a coworker is given still lets it in.
export const SLACK_ALLOW_LINK_TTL_MS = 60 * 60_000
// Back from Slack's allow page: how it went, and for which coworker.
export const SLACK_RESULT_PARAM = 'slack_result'
export const SLACK_COWORKER_PARAM = 'slack_coworker'

// Every connection still bound to the workspace takes a slot, the ones waiting for a reconnect or
// paused included: the slot is what they come back into.
export const SLOT_HOLDING_STATUSES: readonly AppConnectionStatus[] = ['connecting', 'connected', 'needs_reconnect', 'paused']

export const WORKSPACE_APP_COLUMNS = ['workspace_id', 'app_slug', 'status', 'slots', 'trial_ends_at', 'trial_reminder_sent_at', 'trial_settled_at', 'frozen_at'] as const

// What handling a message of a coworker's Slack app or Telegram bot needs of its connection.
export const CHANNEL_CONNECTION_COLUMNS = ['id', 'workspace_id', 'label', 'status', 'pause_reason', 'provider_account_id', 'provider_member_id', 'provider_credentials'] as const

export const APP_CONNECTION_COLUMNS = [
    'id',
    'workspace_id',
    'app_slug',
    'provider_account_id',
    'provider_member_id',
    'label',
    'connected_by',
    'status',
    'paused_until',
    'pause_reason',
    'last_event_at',
    'created_at',
] as const

export type AppConnectionView = {
    id: string
    label: string | null
    status: AppConnectionStatus
    pauseReason: string | null
    pausedUntil: string | null
    createdAt: string
    agents: { id: string; name: string }[]
    // Telegram Pro: how many chats the coworker's bot is in.
    chats?: number
}

export type AppsOverview = {
    slug: AppSlug
    name: string
    stripeSlots: number
    heldSlots: number
    slotPriceCents: number
    // The plan a slot is billed on top of, over the same interval: a trial names both prices.
    planPriceCents: number
    interval: 'monthly' | 'yearly'
    workspaceTrialing: boolean
    subscribed: boolean
    // A lifetime workspace with no slots subscription yet: its next slot is bought through Checkout,
    // with `slotsCheckoutTrialDays` free when it is its first one.
    slotsCheckout: boolean
    slotsCheckoutTrialDays: number
    // Lifetime: slots are given back from the app, and every one ends with the period once the last
    // is given back.
    lifetime: boolean
    // The accounts are given by the organization that runs the workspace: no price, nothing to buy.
    managed: boolean
    slotsEndAt: string | null
    paused: boolean
    subscriberTrialEndsAt: string | null
    allowance: ConnectAllowance
    // The accounts a paid slot holds: the subscriber trial's and the ones paused for want of a slot
    // are not on the bill, so they do not hold the billing dialog's "−" back.
    slotsInUse: number
    canRemoveSlot: boolean
    // Every account of the workspace, `connections` being those the caller reaches (a member limited to
    // some Boxes sees fewer).
    accountCount: number
    connections: AppConnectionView[]
}

export type ConnectOutcome =
    | { status: 'connected'; connectionId: string; label: string | null; trialEndsAt: string | null }
    | { status: 'checkpoint'; connectionId: string; checkpointType: string; sentTo: string | null; link: LinkupLinkCode | null }

export type AgentAppAccount = { connectionId: string; label: string | null; status: string; wakeOnEvents: string[] }
