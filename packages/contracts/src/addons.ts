import { z } from 'zod'

import { coworkerMailLevelSchema } from './board.js'

// The advanced connectors of a workspace: an account, a number, an address or a bot of its own, with its
// own settings, and most of the time events that wake a coworker. The web app, the mobile app and the
// hub read this one description.
export const ADDON_SLUGS = ['linkedin', 'whatsapp', 'email', 'meetings', 'slack', 'teams', 'telegram', 'x'] as const
export const addonSlugSchema = z.enum(ADDON_SLUGS)
export type AddonSlug = z.infer<typeof addonSlugSchema>

export const ADDON_NAMES: Record<AddonSlug, string> = { linkedin: 'LinkedIn Pro', whatsapp: 'WhatsApp Pro', email: 'Email', meetings: 'Meetings', slack: 'Slack', teams: 'Microsoft Teams', telegram: 'Telegram', x: 'X' }

// What is paid in credits, one rate each: only X.
export const ADDON_RATE_KEYS = ['post', 'postWithLink', 'dm', 'dmRead', 'postRead', 'userRead'] as const
export type AddonRateKey = (typeof ADDON_RATE_KEYS)[number]

export const ADDON_EVENT_KEYS = ['message', 'invitationReceived', 'invitationAccepted', 'mail', 'meetingInvite', 'dm', 'mention', 'thread', 'reply', 'command'] as const
export const addonEventKeySchema = z.enum(ADDON_EVENT_KEYS)
export type AddonEventKey = z.infer<typeof addonEventKeySchema>

// What wakes a coworker on each of them, in the order it is shown.
export const ADDON_EVENTS: Record<AddonSlug, readonly AddonEventKey[]> = {
    linkedin: ['message', 'invitationReceived', 'invitationAccepted'],
    whatsapp: ['message'],
    email: ['mail'],
    meetings: ['meetingInvite'],
    slack: ['dm', 'mention', 'thread'],
    teams: ['dm', 'mention', 'thread'],
    telegram: ['dm', 'mention', 'reply', 'command'],
    x: [],
}

// The names Linkup gives its events, which `app_connection_agents.wake_on_events` keeps as they are; the
// events of every other add-on are kept under their own key.
const STORED_EVENTS: Partial<Record<AddonSlug, Partial<Record<AddonEventKey, string>>>> = {
    linkedin: { message: 'message_received', invitationReceived: 'invitation_received', invitationAccepted: 'accepted_invitation' },
    whatsapp: { message: 'message_received' },
}

export function storedAddonEvent(addon: AddonSlug, event: AddonEventKey): string {
    return STORED_EVENTS[addon]?.[event] ?? event
}

export function addonEventOf(addon: AddonSlug, stored: string): AddonEventKey | null {
    return ADDON_EVENTS[addon].find(event => storedAddonEvent(addon, event) === stored) ?? null
}

// Its coworkers, once each: those it wakes for an add-on every coworker comes with, those using it otherwise.
export function coworkersUsing({ everyCoworker, coworkers }: { everyCoworker?: boolean; coworkers: { id: string; events: readonly AddonEventKey[] }[] }): number {
    const rows = everyCoworker ? coworkers.filter(coworker => coworker.events.length > 0) : coworkers
    return new Set(rows.map(coworker => coworker.id)).size
}

// The add-ons as the phone shows them. `hub` answers at once, `machine` holds what only the workspace's
// machine knows (Meetings, X): `loading` in the first until the second is read, `off` when it did not answer.
export const addonsQuerySchema = z.object({ part: z.enum(['hub', 'machine']) })
export type AddonsPart = z.infer<typeof addonsQuerySchema>['part']

const addonTeamMemberSchema = z.object({
    id: z.string(),
    name: z.string(),
    // The caller may not change what this coworker does.
    locked: z.boolean(),
})

export const addonSummarySchema = z.object({
    slug: addonSlugSchema,
    connected: z.boolean(),
    machine: z.enum(['loading', 'off']).nullable(),
    accounts: z.array(z.object({ id: z.string(), name: z.string().nullable(), status: z.enum(['connected', 'signedOut', 'paused', 'connecting']) })),
    // Every coworker of the workspace has it, without being given an account.
    everyCoworker: z.boolean(),
    // Those using it, once per account they hold. `detail` is the coworker's own address; `unreached` says
    // it is switched off, so a meeting invitation never comes. `mailLevel` is on Email only, and left out by a
    // hub older than the field.
    coworkers: z.array(addonTeamMemberSchema.extend({ accountId: z.string().nullable(), detail: z.string().nullable(), events: z.array(addonEventKeySchema), unreached: z.boolean(), mailLevel: coworkerMailLevelSchema.nullable().optional() })),
    // The coworkers an account may be given to, or that may be put in Teams. Empty where that is not how it works.
    team: z.array(addonTeamMemberSchema),
    // Email only: whether the workspace receives any mail.
    receivesMail: z.boolean().nullable(),
    // Null for a workspace its organization pays for. No amount beside `monthly`: on a phone, the store
    // sets it. `rates` is filled for `credits` only.
    cost: z.object({ kind: z.enum(['free', 'included', 'monthly', 'credits']), rates: z.array(z.object({ key: z.enum(ADDON_RATE_KEYS), credits: z.number() })) }).nullable(),
})
export type AddonSummary = z.infer<typeof addonSummarySchema>

export const addonsAnswerSchema = z.object({ addons: z.array(addonSummarySchema) })

// LinkedIn Pro, WhatsApp Pro and X lend an account to a coworker. On the others the account is the
// coworker's own, or every coworker has it.
export const ADDONS_LENT = ['linkedin', 'whatsapp', 'x'] as const satisfies readonly AddonSlug[]
export type LentAddon = (typeof ADDONS_LENT)[number]
export const isLentAddon = (slug: AddonSlug): slug is LentAddon => (ADDONS_LENT as readonly AddonSlug[]).includes(slug)

export const setAddonCoworkerSchema = z.object({ accountId: z.string().min(1).max(128), on: z.boolean() })
export type SetAddonCoworkerInput = z.infer<typeof setAddonCoworkerSchema>

// Every event that wakes the coworker from now on. `accountId` for an add-on that has accounts.
export const setAddonEventsSchema = z.object({ accountId: z.string().min(1).max(128).nullable(), events: z.array(addonEventKeySchema).max(10) })
export type SetAddonEventsInput = z.infer<typeof setAddonEventsSchema>

// The mail level of several coworkers, the Chief of Staff's under `foreman`, each one named.
export const setAddonMailLevelsSchema = z.object({ levels: z.array(z.object({ coworkerId: z.string().min(1).max(64), level: coworkerMailLevelSchema })).min(1).max(500) })
export type SetAddonMailLevelsInput = z.infer<typeof setAddonMailLevelsSchema>
