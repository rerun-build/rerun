// No 'server-only', see lib/email/client.ts: the whole lifecycle module is bundled into a
// Trigger.dev task. One function per sequence, each owning its own subject line: the subject is part
// of the copy, and it has no business being assembled at the call site.
import * as React from 'react'
import {
    AgencyWhiteLabel,
    AgentIdle,
    AgentRecommendations,
    ArchiveExpiring,
    AutomateAgent,
    CardAbandoned,
    ConnectAi,
    ConnectTool,
    MoreTime,
    OnboardingResume,
    OrganizationCheckoutAbandoned,
    organizationCheckoutAbandonedSubject,
    PauseResuming,
    ReferralInvite,
    PaymentFailed,
    RenewalReminder,
    SubscriptionEnding,
    SwitchToYearly,
    TeamInvite,
    TrialEnded,
    TrialEnding,
    TrialFinalNotice,
    TrialStarted,
    UsageDrop,
    UsageReview,
    WorkspacePaused,
    founderNote,
    renderEmail,
    trustpilotInvite,
    type AgencyWhiteLabelVariant,
    type OnboardingResumeStep,
    type RecommendedTemplate,
    type TrialEndedReason,
    type TrialSummary,
    type UsageHighlight,
} from '@rerun/emails'
import { RERUN_BRAND, TRIAL_DAYS, type Brand } from '@rerun/contracts'
import { emailTranslator, type EmailTranslator } from '@rerun/emails/i18n'
import type { Locale } from '@rerun/i18n'
import { brandAppUrl } from '@/lib/brand/urls'
import { MARKETING_FROM, REPLY_TO, TRANSACTIONAL_FROM, getResendClient, redirectDelivery, type SendEmailResult } from '@/lib/email/client'
import { FOUNDER_SENDER } from '@rerun/cloud/senders'
import { emailSender } from '@/lib/email/sender'
import { failureMarker, sendThrottled } from '@/lib/email/throttle'
import { tagAppLinks } from '@/lib/email/tracked-links'
import { listUnsubscribeHeaders } from '@/lib/email/unsubscribeToken'
import { LIFECYCLE_SEQUENCES, type LifecycleSequenceKey } from '@/ee/lib/lifecycle/sequences'

export type { RecommendedTemplate, TrialEndedReason, TrialSummary, UsageHighlight }

// `unsubscribeUrl` is null for the mandatory end-of-access notices. They travel without a
// List-Unsubscribe header rather than offering an opt-out the sweeper then ignores. Without a locale
// the email is written in English, without a brand it is Rerun's.
type Recipient = { to: string; unsubscribeUrl: string | null; locale?: Locale; brand?: Brand }

// A billing email reports a fact with consequences and has to reach the inbox, so it keeps the
// transactional domain. Everything else here is a nudge nobody asked for, and it answers for its own
// complaints on the marketing domain.
function senderFor(key: LifecycleSequenceKey): string {
    return LIFECYCLE_SEQUENCES[key].category === 'billing' ? TRANSACTIONAL_FROM : MARKETING_FROM
}

function translatorFor({ locale, brand = RERUN_BRAND }: Recipient): EmailTranslator {
    return emailTranslator(locale, brand.name)
}

function frameOf({ unsubscribeUrl, locale, brand = RERUN_BRAND }: Recipient) {
    return { appUrl: brandAppUrl(brand), unsubscribeUrl: unsubscribeUrl ?? undefined, locale, brand }
}

async function deliver(recipient: Recipient, key: LifecycleSequenceKey, subject: string, element: React.ReactElement): Promise<SendEmailResult> {
    const resend = getResendClient()
    if (!resend) {
        console.warn(`[email] RESEND_API_KEY missing, skipping ${key} email`)
        return { ok: true, id: null, skipped: true }
    }

    const { html, text } = tagAppLinks(await renderEmail(element), brandAppUrl(recipient.brand ?? RERUN_BRAND), key)
    const delivery = redirectDelivery(recipient.to, subject)

    const { data, error } = await sendThrottled(() =>
        resend.emails.send({
            ...emailSender(recipient.brand ?? RERUN_BRAND, senderFor(key)),
            to: delivery.to,
            subject: delivery.subject,
            html,
            text,
            ...(recipient.unsubscribeUrl ? { headers: listUnsubscribeHeaders(recipient.unsubscribeUrl) } : {}),
        }),
    )
    if (error) {
        console.error(`[email] failed to send ${key} email`, error)
        return { ok: false, error: failureMarker(error) }
    }
    return { ok: true, id: data?.id ?? null }
}

// What a co-founder writes himself: plain text from a person, the answer going to the help inbox. Not
// sent where no founder writes (a self-hosted install) nor under an organization's brand.
async function deliverFromFounder(
    recipient: Recipient,
    key: LifecycleSequenceKey,
    write: (frame: { unsubscribeUrl: string; locale?: Locale; brand: Brand }) => { subject: string; text: string },
): Promise<SendEmailResult> {
    const resend = getResendClient()
    if (!resend) return { ok: true, id: null, skipped: true }
    if (!FOUNDER_SENDER || !recipient.unsubscribeUrl) return { ok: false, error: 'no founder sender' }
    const { subject, text } = write({ unsubscribeUrl: recipient.unsubscribeUrl, locale: recipient.locale, brand: recipient.brand ?? RERUN_BRAND })
    const name = FOUNDER_SENDER.names[recipient.locale ?? 'en'] ?? FOUNDER_SENDER.names.en
    const delivery = redirectDelivery(recipient.to, subject)
    const { data, error } = await sendThrottled(() =>
        resend.emails.send({ from: `${name} <${FOUNDER_SENDER!.address}>`, replyTo: REPLY_TO, to: delivery.to, subject: delivery.subject, text, headers: listUnsubscribeHeaders(recipient.unsubscribeUrl!) }),
    )
    if (error) {
        console.error(`[email] failed to send ${key} email`, error)
        return { ok: false, error: failureMarker(error) }
    }
    return { ok: true, id: data?.id ?? null }
}

export function sendFounderNoteEmail(recipient: Recipient, input: { firstName: string | null; videoUrl: string }): Promise<SendEmailResult> {
    return deliverFromFounder(recipient, 'founder_note', frame => founderNote({ ...input, ...frame }))
}

export function sendOnboardingResumeEmail(recipient: Recipient, input: { firstName: string | null; step?: OnboardingResumeStep; resumeUrl: string; videoUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'onboarding_resume', translatorFor(recipient)('subjects.onboardingResume'), React.createElement(OnboardingResume, { ...input, ...frameOf(recipient) }))
}

export function sendAgentRecommendationsEmail(
    recipient: Recipient,
    input: { companyName: string | null; websiteDomain: string | null; templates: RecommendedTemplate[]; browseUrl: string },
): Promise<SendEmailResult> {
    const t = translatorFor(recipient)
    const subject = t('subjects.agentRecommendations', { count: input.templates.length, company: input.companyName ?? t('agentRecommendations.yourCompany') })
    return deliver(recipient, 'agent_recommendations', subject, React.createElement(AgentRecommendations, { ...input, ...frameOf(recipient) }))
}

export function sendAgentIdleEmail(recipient: Recipient, input: { agentName: string; createdLabel: string; agentUrl: string; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'agent_idle', translatorFor(recipient)('subjects.agentIdle', { agentName: input.agentName }), React.createElement(AgentIdle, { ...input, ...frameOf(recipient) }))
}

export function sendTeamInviteEmail(recipient: Recipient, input: { workspaceName: string; agentName: string; inviteUrl: string; dayOnUs: boolean; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'team_invite', translatorFor(recipient)('subjects.teamInvite', { workspaceName: input.workspaceName }), React.createElement(TeamInvite, { ...input, ...frameOf(recipient) }))
}

export function sendAutomateAgentEmail(
    recipient: Recipient,
    input: { agentName: string; scheduleUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.automateAgent')
    return deliver(recipient, 'automate_agent', subject, React.createElement(AutomateAgent, { ...input, ...frameOf(recipient) }))
}

export function sendTrialStartedEmail(recipient: Recipient, input: { workspaceName: string | null; trialDays: number; trialEndsLabel: string; monthlyPriceLabel: string; includedLabel: string; hasCard: boolean; workspaceUrl: string; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'trial_started', translatorFor(recipient)('subjects.trialStarted', { trialDays: input.trialDays }), React.createElement(TrialStarted, { ...input, ...frameOf(recipient) }))
}

export function sendConnectAiEmail(recipient: Recipient, input: { agentName: string; connectUrl: string; dayOnUs: boolean; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'connect_ai', translatorFor(recipient)('subjects.connectAi'), React.createElement(ConnectAi, { ...input, ...frameOf(recipient) }))
}

export function sendCardAbandonedEmail(recipient: Recipient, input: { variant: 'reminder' | 'cardless'; actionUrl: string }): Promise<SendEmailResult> {
    const key = input.variant === 'reminder' ? 'card_abandoned_1h' : 'card_abandoned_24h'
    const subject = input.variant === 'reminder' ? translatorFor(recipient)('subjects.cardAbandonedReminder') : translatorFor(recipient)('subjects.cardAbandonedCardless', { days: TRIAL_DAYS })
    return deliver(recipient, key, subject, React.createElement(CardAbandoned, { ...input, ...frameOf(recipient) }))
}

export function sendOrganizationCheckoutAbandonedEmail(recipient: Recipient, input: { variant: 'reminder' | 'lastCall'; organizationName: string; clientName: string | null; actionUrl: string }): Promise<SendEmailResult> {
    const key = input.variant === 'reminder' ? 'organization_checkout_1h' : 'organization_checkout_24h'
    const subject = organizationCheckoutAbandonedSubject(input.variant, input.organizationName, input.clientName, recipient.locale)
    return deliver(recipient, key, subject, React.createElement(OrganizationCheckoutAbandoned, { ...input, ...frameOf(recipient) }))
}

export function sendMoreTimeEmail(recipient: Recipient, input: { light: boolean; agentName: string; days: number; claimUrl: string; boardUrl?: string }): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)(input.light ? 'subjects.moreTimeLight' : 'subjects.moreTime', { count: input.days })
    return deliver(recipient, 'more_time', subject, React.createElement(MoreTime, { ...input, ...frameOf(recipient) }))
}

export function sendConnectToolEmail(recipient: Recipient, input: { agentName: string; toolName?: string; connectUrl: string; videoUrl?: string; dayOnUs: boolean; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'connect_tool', input.toolName ? translatorFor(recipient)('subjects.connectTool', { tool: input.toolName }) : translatorFor(recipient)('subjects.connectToolAny'), React.createElement(ConnectTool, { ...input, ...frameOf(recipient) }))
}

export function sendWorkspacePausedEmail(recipient: Recipient, input: { workspaceName: string | null; pausedLabel: string; keptUntilLabel: string; billingUrl: string; boardUrl?: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'workspace_paused', translatorFor(recipient)('subjects.workspacePaused', { keptUntil: input.keptUntilLabel }), React.createElement(WorkspacePaused, { ...input, ...frameOf(recipient) }))
}

export function sendTrialEndingEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; trialEndsLabel: string; daysLeft: number; keptUntilLabel: string; billingUrl: string; hasCard: boolean; chargeLabel: string; amountLabel?: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.trialEnding', { daysLeft: input.daysLeft })
    return deliver(recipient, 'trial_ending_3d', subject, React.createElement(TrialEnding, { ...input, ...frameOf(recipient) }))
}

export function sendTrialFinalNoticeEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; trialEndsLabel: string; pausedLabel: string; keptUntilLabel: string; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    return deliver(recipient, 'trial_ending_2h', translatorFor(recipient)('subjects.trialFinalNoticeNoCard'), React.createElement(TrialFinalNotice, { ...input, ...frameOf(recipient) }))
}

export function sendTrialEndedEmail(
    recipient: Recipient,
    input: { reason: TrialEndedReason; workspaceName: string | null; trialEndedLabel: string; pausedLabel: string; keptUntilLabel: string; summary?: TrialSummary; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    // The deadline belongs in the subject: this is the one email in the set whose whole point is a
    // date, and an inbox that shows only subject lines has to carry it.
    const t = translatorFor(recipient)
    const subject = input.reason === 'payment_failed' ? t('subjects.trialEndedPaymentFailed') : t('subjects.trialEndedNoCard')
    return deliver(recipient, 'trial_ended', subject, React.createElement(TrialEnded, { ...input, ...frameOf(recipient) }))
}

export function sendPaymentFailedEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; amountLabel?: string; pausedLabel: string; pausedInDays: number; firstCharge?: boolean; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const { pausedInDays, ...props } = input
    return deliver(recipient, 'payment_failed', translatorFor(recipient)('subjects.paymentFailed', { days: pausedInDays }), React.createElement(PaymentFailed, { ...props, ...frameOf(recipient) }))
}

// One email for the three rungs of the cancellation ladder, so the rung it was sent for has to
// travel with it: the sender domain and the log line are read from it.
export function sendSubscriptionEndingEmail(
    recipient: Recipient,
    key: LifecycleSequenceKey,
    input: { workspaceName: string | null; endsLabel: string; daysLeft: number; keptUntilLabel: string; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.subscriptionEnding', { daysLeft: Math.max(input.daysLeft, 1) })
    return deliver(recipient, key, subject, React.createElement(SubscriptionEnding, { ...input, ...frameOf(recipient) }))
}

export function sendArchiveExpiringEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; pausedLabel: string; deletionLabel: string; agentCount: number; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.archiveExpiring', { date: input.deletionLabel })
    return deliver(recipient, 'workspace_archive_expiring', subject, React.createElement(ArchiveExpiring, { ...input, ...frameOf(recipient) }))
}

export function sendRenewalReminderEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; renewsLabel: string; daysLeft: number; amountLabel?: string; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.renewalReminder', { daysLeft: Math.max(input.daysLeft, 1) })
    return deliver(recipient, 'renewal_reminder_7d', subject, React.createElement(RenewalReminder, { ...input, ...frameOf(recipient) }))
}


export function sendPauseResumingEmail(
    recipient: Recipient,
    input: { workspaceName: string | null; backLabel: string; daysLeft: number; amountLabel?: string; billingUrl: string; boardUrl?: string },
): Promise<SendEmailResult> {
    const subject = translatorFor(recipient)('subjects.pauseResuming', { daysLeft: Math.max(input.daysLeft, 1), date: input.backLabel })
    return deliver(recipient, 'pause_resuming_3d', subject, React.createElement(PauseResuming, { ...input, ...frameOf(recipient) }))
}

export function sendSwitchToYearlyEmail(recipient: Recipient, input: { firstName: string | null; percent: number; activeDays: number; billingUrl: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'switch_to_yearly', translatorFor(recipient)('subjects.switchToYearly', { percent: input.percent }), React.createElement(SwitchToYearly, { ...input, ...frameOf(recipient) }))
}

export function sendReferralInviteEmail(recipient: Recipient, input: { firstName: string | null; link: string; cap: number; referralsUrl: string }): Promise<SendEmailResult> {
    return deliver(recipient, 'referral_invite', translatorFor(recipient)('subjects.referralInvite'), React.createElement(ReferralInvite, { ...input, ...frameOf(recipient) }))
}

// One email for the four quarters, so the rung it was sent for travels with it.
export function sendUsageReviewEmail(
    recipient: Recipient,
    key: LifecycleSequenceKey,
    input: { firstName: string | null; months: number; runs?: number; coworkers?: number; highlight?: UsageHighlight; actionUrl: string; referral?: { link: string; cap: number }; boardUrl?: string },
): Promise<SendEmailResult> {
    return deliver(recipient, key, translatorFor(recipient)('subjects.usageReview', { months: input.months }), React.createElement(UsageReview, { ...input, ...frameOf(recipient) }))
}

export function sendUsageDropEmail(recipient: Recipient, input: { firstName: string | null; runs?: number; idea?: { title: string; line: string; url: string } }): Promise<SendEmailResult> {
    return deliver(recipient, 'usage_drop', translatorFor(recipient)('subjects.usageDrop'), React.createElement(UsageDrop, { ...input, ...frameOf(recipient) }))
}

const AGENCY_KEYS: Record<AgencyWhiteLabelVariant, LifecycleSequenceKey> = { intro: 'agency_white_label', cancelled: 'agency_cancelled' }
const AGENCY_SUBJECTS = { intro: 'subjects.agencyWhiteLabelIntro', cancelled: 'subjects.agencyWhiteLabelCancelled' } as const

export function sendAgencyWhiteLabelEmail(
    recipient: Recipient,
    input: { variant: AgencyWhiteLabelVariant; firstName: string | null; videoUrl: string; thumbnailUrl: string; whiteLabelUrl: string; callUrl: string },
): Promise<SendEmailResult> {
    return deliver(recipient, AGENCY_KEYS[input.variant], translatorFor(recipient)(AGENCY_SUBJECTS[input.variant]), React.createElement(AgencyWhiteLabel, { ...input, ...frameOf(recipient) }))
}

export function sendTrustpilotInviteEmail(recipient: Recipient, input: { firstName: string | null; reviewUrl: string }): Promise<SendEmailResult> {
    return deliverFromFounder(recipient, 'trustpilot_invite', frame => trustpilotInvite({ ...input, ...frame }))
}
