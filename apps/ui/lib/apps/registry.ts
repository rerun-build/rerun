import type { SlotAppSlug } from '@rerun/contracts'
import type { ErrorCode, ErrorParams } from '@/lib/i18n/action-error'
import { APP_INFO, type AppInfo } from './catalog'
import { LINKEDIN_WEBHOOK_EVENTS, linkedinProfile, linkedinSignInRefusal } from './linkedin/connect'
import * as linkedinEvents from './linkedin/events'
import * as linkedinQuotas from './linkedin/quotas'
import { LINKEDIN_SCOPES, LINKEDIN_TOOLS } from './linkedin/tools'
import { deleteAccount, type LinkupError, type LinkupPlatform } from './linkup/client'
import { WHATSAPP_WEBHOOK_EVENTS, whatsappProfile, whatsappSessionClosed, whatsappSignInRefusal } from './whatsapp/connect'
import type { InboundMessage } from './whatsapp/chat-access'
import * as whatsappEvents from './whatsapp/events'
import * as whatsappQuotas from './whatsapp/quotas'
import { WHATSAPP_SCOPES, WHATSAPP_TOOLS } from './whatsapp/tools'
import { deleteSlackApp } from './slack/connections'
import * as slackQuotas from './slack/quotas'
import { SLACK_SCOPES, SLACK_TOOLS } from './slack/tools'
import { deleteTeamsBot } from './teams/connections'
import * as teamsQuotas from './teams/quotas'
import { TEAMS_SCOPES, TEAMS_TOOLS } from './teams/tools'
import { deleteTelegramBot } from './telegram/connections'
import * as telegramQuotas from './telegram/quotas'
import { TELEGRAM_SCOPES, TELEGRAM_TOOLS } from './telegram/tools'
import type { AttachmentSummary } from './attachments'
import type { AttachmentRef } from './linkup/client'
import type { EnvelopeKind, LinkupEnvelope, WakeAccount } from './linkup/envelope'
import type { AppScope, AppTool } from './tools'
import { APP_SLUGS, type AppSlug } from './types'

// What every paid app shares, whoever provides it: the tools a coworker calls and how
// fast. Adding an app is one entry here, its row in catalog.ts, and its folder of tools, quotas and
// events. Methods rather than function properties: each app narrows its own actions and events,
// which a method signature accepts.
type PaidApp = AppInfo & {
    tools: AppTool[]
    scopes: Record<string, AppScope>
    quotaClaim(action: string, at: Date): { periods: string[]; maxes: number[] }
    quotaNotice(action: string, counts: number[]): string | null
    quotaPace(action: string): string
    // What a coworker without an account can still read elsewhere, told when it is refused one.
    readWithoutAccount?: string
    // Ends what the provider keeps for an account whose row is gone. The caller decides whether a
    // failure stops it.
    deleteProviderAccount: (accountId: string) => Promise<void>
    // While the workspace is frozen: Linkup bills every day an account stays, so it is deleted and
    // reconnected after the restore; a coworker's Slack app, Teams bot or Telegram bot costs nothing and is only
    // paused.
    keepsAccountWhileFrozen: boolean
}

// An app reached through Linkup: it signs in with the person's own credentials, Linkup posts its
// events to /api/webhooks/linkup, and a coworker is woken by a trigger on the engine.
export type LinkupApp = PaidApp & {
    provider: 'linkup'
    platform: LinkupPlatform
    webhookEvents: readonly string[]
    envelopeKind(envelope: LinkupEnvelope): EnvelopeKind
    wakePayload(event: string, envelope: LinkupEnvelope, account: WakeAccount, attachments: AttachmentSummary[]): Record<string, unknown>
    // The ids a file of this envelope is downloaded with, besides its own.
    attachmentBase(envelope: LinkupEnvelope): AttachmentRef
    // Who wrote, for an app whose account routes each sender to a coworker of their own.
    senderNumber?(envelope: LinkupEnvelope): string | null
    // For an account that holds someone's private chats: each coworker reads only the chats it is
    // given, is woken only by the messages it asked for, and may be set to read only
    // (whatsapp/chat-access.ts). The chat, kind and words of a message, which that is checked on.
    chatAccess?: { messageOf(envelope: LinkupEnvelope): InboundMessage }
    wakeTrigger: { name: string; description(brandName: string): string; prompt(events: string[]): string }
    // What the account is called in the app, and the id that tells one person from another across
    // reconnects: the free trial is claimed on it.
    profile(accountId: string): Promise<{ label: string; memberId: string }>
    // What the person reads when the provider turns the sign-in down.
    signInRefusal(message: string): { code: ErrorCode; params?: ErrorParams }
    // A provider failure that means the account is gone, which the provider does not say as such.
    sessionClosed?(err: LinkupError): boolean
}

// A coworker of its own in the customer's Slack: one Slack app per coworker, created with the
// workspace's configuration token, woken by a DM or a mention (lib/apps/slack).
type SlackApp = PaidApp & { provider: 'slack' }

// A coworker of its own in the customer's Microsoft Teams: one bot per coworker, run from Rerun's Azure and
// published in the organization's catalogue, woken by a message or a mention (lib/apps/teams).
type TeamsApp = PaidApp & { provider: 'teams' }

// A coworker of its own on Telegram: one bot per coworker, made by the person with @BotFather, woken
// by a message written to it (lib/apps/telegram).
type TelegramApp = PaidApp & { provider: 'telegram' }

export type AppDefinition = LinkupApp | SlackApp | TeamsApp | TelegramApp

const APPS: Record<AppSlug, AppDefinition> = {
    linkedin: {
        ...APP_INFO.linkedin,
        provider: 'linkup',
        platform: 'linkedin',
        webhookEvents: LINKEDIN_WEBHOOK_EVENTS,
        tools: LINKEDIN_TOOLS,
        scopes: LINKEDIN_SCOPES,
        quotaClaim: linkedinQuotas.quotaClaim,
        quotaNotice: linkedinQuotas.quotaNotice,
        quotaPace: linkedinQuotas.quotaPace,
        envelopeKind: linkedinEvents.envelopeKind,
        wakePayload: linkedinEvents.wakePayload,
        attachmentBase: linkedinEvents.attachmentBase,
        wakeTrigger: { name: 'LinkedIn events', description: brandName => `Created by LinkedIn Pro. Fired by ${brandName} when one of the chosen LinkedIn events happens.`, prompt: linkedinEvents.wakeTriggerPrompt },
        profile: linkedinProfile,
        signInRefusal: linkedinSignInRefusal,
        deleteProviderAccount: deleteAccount,
        keepsAccountWhileFrozen: false,
        readWithoutAccount: 'Public LinkedIn profiles, posts and company pages need no account: read them with paid_data.',
    },
    whatsapp: {
        ...APP_INFO.whatsapp,
        provider: 'linkup',
        platform: 'whatsapp',
        webhookEvents: WHATSAPP_WEBHOOK_EVENTS,
        tools: WHATSAPP_TOOLS,
        scopes: WHATSAPP_SCOPES,
        quotaClaim: whatsappQuotas.quotaClaim,
        quotaNotice: whatsappQuotas.quotaNotice,
        quotaPace: whatsappQuotas.quotaPace,
        envelopeKind: whatsappEvents.envelopeKind,
        wakePayload: whatsappEvents.wakePayload,
        attachmentBase: whatsappEvents.attachmentBase,
        senderNumber: whatsappEvents.senderNumber,
        chatAccess: { messageOf: whatsappEvents.inboundMessage },
        wakeTrigger: { name: 'WhatsApp messages', description: brandName => `Created by WhatsApp Pro. Fired by ${brandName} when a message reaches the WhatsApp number.`, prompt: whatsappEvents.wakeTriggerPrompt },
        profile: whatsappProfile,
        signInRefusal: whatsappSignInRefusal,
        sessionClosed: whatsappSessionClosed,
        deleteProviderAccount: deleteAccount,
        keepsAccountWhileFrozen: false,
    },
    slack: {
        ...APP_INFO.slack,
        provider: 'slack',
        tools: SLACK_TOOLS,
        scopes: SLACK_SCOPES,
        quotaClaim: slackQuotas.quotaClaim,
        quotaNotice: slackQuotas.quotaNotice,
        quotaPace: slackQuotas.quotaPace,
        deleteProviderAccount: deleteSlackApp,
        keepsAccountWhileFrozen: true,
    },
    teams: {
        ...APP_INFO.teams,
        provider: 'teams',
        tools: TEAMS_TOOLS,
        scopes: TEAMS_SCOPES,
        quotaClaim: teamsQuotas.quotaClaim,
        quotaNotice: teamsQuotas.quotaNotice,
        quotaPace: teamsQuotas.quotaPace,
        deleteProviderAccount: deleteTeamsBot,
        keepsAccountWhileFrozen: true,
    },
    telegram: {
        ...APP_INFO.telegram,
        provider: 'telegram',
        tools: TELEGRAM_TOOLS,
        scopes: TELEGRAM_SCOPES,
        quotaClaim: telegramQuotas.quotaClaim,
        quotaNotice: telegramQuotas.quotaNotice,
        quotaPace: telegramQuotas.quotaPace,
        deleteProviderAccount: deleteTelegramBot,
        keepsAccountWhileFrozen: true,
    },
}

export function appDefinition(slug: AppSlug): AppDefinition {
    return APPS[slug]
}

// Linkup bills every account it holds, which is what a slot pays for: its apps are the ones sold by the slot.
type LinkupAppSlug = SlotAppSlug

// For what only a Linkup app has: its sign-in, its envelopes, its wake-up trigger.
export function linkupApp(slug: AppSlug): LinkupApp {
    const app = APPS[slug]
    if (app.provider !== 'linkup') throw new Error(`${slug} is not reached through Linkup`)
    return app
}

export function isLinkupSlug(slug: AppSlug): slug is LinkupAppSlug {
    return APPS[slug].provider === 'linkup'
}

export function linkupSlugs(): LinkupAppSlug[] {
    return APP_SLUGS.filter(isLinkupSlug)
}

export function linkupPlatforms(): string[] {
    return linkupSlugs().map(slug => linkupApp(slug).platform)
}
