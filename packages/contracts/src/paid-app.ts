import { z } from 'zod'

import { hubErrorSchema } from './hub-endpoint.js'

// The apps whose accounts the workspace holds itself (LinkedIn Pro, WhatsApp Pro, Slack, Microsoft Teams, Telegram), lent
// to the coworkers that act with them.
export const PAID_APP_SLUGS = ['linkedin', 'whatsapp', 'slack', 'teams', 'telegram'] as const
export const paidAppSlugSchema = z.enum(PAID_APP_SLUGS)
export type PaidAppSlug = z.infer<typeof paidAppSlugSchema>

// The ones sold: each account sits in a slot the plan bills. A coworker's own Slack app or Telegram bot
// comes with every plan, and answers `free_slot` for as many as the workspace adds.
export const SLOT_APP_SLUGS = ['linkedin', 'whatsapp'] as const satisfies readonly PaidAppSlug[]
export type SlotAppSlug = (typeof SLOT_APP_SLUGS)[number]

export function appNeedsSlot(slug: PaidAppSlug): slug is SlotAppSlug {
    return (SLOT_APP_SLUGS as readonly PaidAppSlug[]).includes(slug)
}

// The catalogue row a coworker installs each paid app from.
export const PAID_APP_SERVICE_SLUGS: Record<PaidAppSlug, string> = { linkedin: 'linkedin-pro', whatsapp: 'whatsapp-pro', slack: 'slack-pro', teams: 'teams-pro', telegram: 'telegram-pro' }

export function paidAppOfService(serviceSlug: string): PaidAppSlug | null {
    return PAID_APP_SLUGS.find(app => PAID_APP_SERVICE_SLUGS[app] === serviceSlug) ?? null
}

// How the next account gets its slot: a paid slot is empty, the workspace's own trial lends it one,
// its first account is free for the subscriber trial, or a slot has to be bought first.
export const PAID_APP_ALLOWANCES = ['free_slot', 'workspace_trial_slot', 'subscriber_trial', 'buy_slot'] as const

// Every account that holds a slot: being connected, connected, signed out, or paused for want of one.
export const PAID_APP_CONNECTION_STATUSES = ['connecting', 'connected', 'needs_reconnect', 'paused'] as const

export const paidAppConnectionSchema = z.object({
    id: z.string(),
    // The profile's name or the number, once the sign-in went through.
    label: z.string().nullable(),
    status: z.enum(PAID_APP_CONNECTION_STATUSES),
    // The coworkers that act with it; for Slack and Telegram, the coworker it is.
    agents: z.array(z.object({ id: z.string(), name: z.string() })),
})
export type PaidAppConnection = z.infer<typeof paidAppConnectionSchema>

// GET /api/v1/apps/{app}: what the workspace holds of a paid app and what it may connect next.
export const paidAppViewSchema = z.object({
    app: paidAppSlugSchema,
    name: z.string(),
    // A plan that runs: without it nothing connects.
    subscribed: z.boolean(),
    // An organization gives the accounts of its client workspaces: nothing to buy here.
    managed: z.boolean(),
    // The workspace's machine is archived, or the app frozen with it.
    paused: z.boolean(),
    allowance: z.enum(PAID_APP_ALLOWANCES),
    // The free days of the subscriber trial still running.
    trialEndsAt: z.string().nullable(),
    // Slots set to end that the next account puts back on the bill, all apps together: agreed to before it
    // connects. Null when it bills nothing again, absent from an older hub.
    resumes: z.object({ slots: z.number(), endsAt: z.string() }).nullish(),
    // The caller's role connects and removes the workspace's accounts.
    canConnect: z.boolean(),
    connections: z.array(paidAppConnectionSchema),
    // Slack only: the customer's Slack, set up once with a configuration token.
    slack: z.object({ teamName: z.string().nullable(), tokenReady: z.boolean() }).nullable(),
})
export type PaidAppView = z.infer<typeof paidAppViewSchema>

// E.164: a plus, a country code that never starts with 0, then digits.
export const e164PhoneSchema = z.string().trim().regex(/^\+[1-9]\d{6,14}$/)

const connectionIdSchema = z.uuid()
const countrySchema = z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/)

// The password goes to the provider and nowhere else: it is neither stored nor logged by the hub.
export const linkedinConnectRequestSchema = z.union([
    z.object({ connectionId: connectionIdSchema.optional(), country: countrySchema, email: z.string().trim().email().max(320), password: z.string().min(1).max(500) }),
    z.object({ connectionId: connectionIdSchema.optional(), country: countrySchema, loginToken: z.string().trim().min(10).max(4000) }),
])
export type LinkedinConnectRequest = z.infer<typeof linkedinConnectRequestSchema>

// The phone links with a pairing code: the QR code would be on the very screen that has to scan it.
export const whatsappConnectRequestSchema = z.object({ connectionId: connectionIdSchema.optional(), phoneNumber: e164PhoneSchema, pairingCode: z.boolean() })
export type WhatsappConnectRequest = z.infer<typeof whatsappConnectRequestSchema>

// POST /api/v1/apps/{app}/connections: a LinkedIn sign-in, or a WhatsApp number to link.
export const paidAppConnectRequestSchema = z.union([linkedinConnectRequestSchema, whatsappConnectRequestSchema])

export const paidAppCheckpointRequestSchema = z.object({ code: z.string().trim().max(20).optional() })

// What WhatsApp hands back to link the number: the code to type in WhatsApp, and how long it lasts.
export const paidAppLinkCodeSchema = z.object({ pairingCode: z.string().nullable(), expiresInSeconds: z.number().nullable() })
export type PaidAppLinkCode = z.infer<typeof paidAppLinkCodeSchema>

// A sign-in that went through, or one still waiting: a code LinkedIn sent (`sentTo`), an approval in
// the LinkedIn app (`app_approval`), the pairing code to type in WhatsApp.
export const paidAppConnectOutcomeSchema = z.discriminatedUnion('status', [
    z.object({ status: z.literal('connected'), connectionId: z.string(), label: z.string().nullable(), trialEndsAt: z.string().nullable() }),
    z.object({ status: z.literal('checkpoint'), connectionId: z.string(), checkpointType: z.string(), sentTo: z.string().nullable(), link: paidAppLinkCodeSchema.nullable() }),
])
export type PaidAppConnectOutcome = z.infer<typeof paidAppConnectOutcomeSchema>

export const paidAppNewCodeSchema = z.object({ link: paidAppLinkCodeSchema.nullable() })

// Why the hub turned a step down, beside the sentence it reads out: `needs_slot` sends the person to
// buy one, `not_entitled` to the plan, `paused` back to the accounts.
export const PAID_APP_REFUSALS = ['needs_slot', 'not_entitled', 'paused', 'too_many_attempts', 'refused', 'trial_used', 'duplicate', 'unknown'] as const
export type PaidAppRefusal = (typeof PAID_APP_REFUSALS)[number]
export const paidAppRefusalSchema = hubErrorSchema.extend({ reason: z.enum(PAID_APP_REFUSALS).optional() })

// Who answers on a WhatsApp number, sender by sender, and who gets the senders it does not list.
export const whatsappUnlistedRouteSchema = z.discriminatedUnion('kind', [z.object({ kind: z.literal('everyone') }), z.object({ kind: z.literal('nobody') }), z.object({ kind: z.literal('agent'), agentId: z.uuid() })])
export type WhatsappUnlistedRoute = z.infer<typeof whatsappUnlistedRouteSchema>

export const whatsappSenderRouteRequestSchema = z.object({ number: e164PhoneSchema, name: z.string().trim().max(80).nullable(), agentId: z.uuid() })

export const whatsappSenderAgentRequestSchema = z.object({ agentId: z.uuid() })

export const whatsappRoutingSchema = z.object({
    connectionId: z.string(),
    label: z.string().nullable(),
    senders: z.array(z.object({ id: z.string(), name: z.string().nullable(), number: z.string(), agentId: z.string() })),
    unlisted: z.discriminatedUnion('kind', [z.object({ kind: z.literal('everyone') }), z.object({ kind: z.literal('nobody') }), z.object({ kind: z.literal('agent'), agentId: z.string() })]),
    // The Chief of Staff first, then every coworker still running.
    coworkers: z.array(z.object({ id: z.string(), name: z.string() })),
})
export type WhatsappRouting = z.infer<typeof whatsappRoutingSchema>

// The configuration token api.slack.com/apps shows, pasted as it is: both tokens or the refresh one.
export const slackWorkspaceRequestSchema = z.object({ pasted: z.string().min(1).max(2000) })
export const slackWorkspaceSchema = z.object({ teamId: z.string() })

// The coworker's own app, created in the customer's Slack: the page that allows it in.
export const slackCoworkerAddedSchema = z.object({ connectionId: z.string(), authorizeUrl: z.string() })

// The customer's Microsoft 365: one sign-in of its Teams admin, then coworkers come and go. `adminLink` is the
// page sent to that admin when somebody else sets it up, `signInUrl` goes to Microsoft for whoever asked.
export const teamsSetupSchema = z.object({ status: z.enum(['new', 'connected', 'expired']), organization: z.string().nullable(), adminLink: z.string(), signInUrl: z.string() })
export type TeamsSetup = z.infer<typeof teamsSetupSchema>
export const teamsCoworkerAddedSchema = z.object({ connectionId: z.string() })

// Telegram: the token @BotFather gave for the coworker's bot, alone or with the whole message around it, as on the web.
export const telegramBotRequestSchema = z.object({ token: z.string().trim().min(1).max(4000) })
export const telegramBotAddedSchema = z.object({ connectionId: z.string(), username: z.string(), trialEndsAt: z.string().nullable() })
export type TelegramBotAdded = z.infer<typeof telegramBotAddedSchema>
