// Delivery for one candidate. What the ladder could not settle is settled here: the recipient has
// to have an address, and the recommendation email rebuilds its list for real and backs out if the
// catalogue no longer has two solid picks for this account. The unique indexes on
// `lifecycle_emails` are what make a second attempt harmless.
//
// No 'server-only' anywhere in the import graph, see lib/email/client.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import { captureServer, deterministicUuid } from '@rerun/analytics/server'
import type { Database } from '@/app/api/database.types'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import type { SendEmailResult } from '@/lib/email/client'
import { ARCHIVE_RETENTION_DAYS } from '@/lib/archive/retention'
import {
    sendAgencyWhiteLabelEmail,
    sendAgentIdleEmail,
    sendAgentRecommendationsEmail,
    sendArchiveExpiringEmail,
    sendAutomateAgentEmail,
    sendConnectAiEmail,
    sendConnectToolEmail,
    sendMoreTimeEmail,
    sendCardAbandonedEmail,
    sendFounderNoteEmail,
    sendOnboardingResumeEmail,
    sendPauseResumingEmail,
    sendReferralInviteEmail,
    sendRenewalReminderEmail,
    sendSubscriptionEndingEmail,
    sendSwitchToYearlyEmail,
    sendTeamInviteEmail,
    sendTrialEndedEmail,
    sendTrialEndingEmail,
    sendTrialFinalNoticeEmail,
    sendTrustpilotInviteEmail,
    sendUsageDropEmail,
    sendUsageReviewEmail,
    sendWorkspacePausedEmail,
    type UsageHighlight,
} from '@/ee/lib/email/lifecycle-emails'
import { actionLinkUrl } from '@/ee/lib/billing/action-link'
import { REFERRAL_MONTHS_CAP, referralLink } from '@/ee/lib/billing/referral'
import { ensureReferralCode, userById } from '@/ee/services/referral-attach.service'
import { isMoreTimeOffered, loadMoreTimeFacts, MORE_TIME_DAYS } from '@/ee/lib/billing/more-time'
import { arePaidAppsOffered, isStoragePackOffered, PLAN_CURRENCY } from '@/ee/lib/billing/plans'
import { intervalOfItems, stripe } from '@/ee/lib/billing/stripe'
import { formatAmount, isWhiteLabel, PLAN_PRICES_CENTS, STORAGE_PACK_GIB, yearlyDiscountPercent, type Brand } from '@rerun/contracts'
import { FOUNDER_SENDER } from '@rerun/cloud/senders'
import { isRetriableFailure } from '@/lib/email/throttle'
import { buildUnsubscribeUrl } from '@/lib/email/unsubscribeToken'
import { isTeamAddress } from '@/lib/notifications/marketing-audience'
import { BANNER_WARM_BACKGROUND_MS, emailBoardBanner } from '@/lib/email/board-banner'
import { emailDateLabel, emailTimeLabel } from '@/lib/email/date-labels'
import { recipientLocale } from '@/lib/i18n/recipient-locale'
import { emailTranslator, type EmailTranslator } from '@rerun/emails/i18n'
import type { Locale } from '@rerun/i18n'
import type { TeamStatus } from '@/lib/og/team-board'
import { BOX_DELETION_GRACE_MS, paymentFailedPauseAt } from '@/ee/lib/billing/grace'
import { warmTemplateEmailCards } from '@/lib/templates/email-card'
import { loadRecommendCandidates, recommendTemplates } from '@/lib/templates/recommend'
import type { LifecycleCandidate, LifecycleSnapshot } from './decide'
import { loadRecipient, type LifecycleRecipient } from './recipient'
import { activeDaysWithin } from './activity'
import { LIFECYCLE_SEQUENCES, USAGE_REVIEW_MONTHS, type UsageReviewKey } from './sequences'
import { usageHighlightOf } from './usage-review'
import { recordLifecycleEmail } from './store'
import { DAYS_PER_STEP, REWARDED_STEPS, rewardsOf, type RewardedStepId } from '@/lib/onboarding/getting-started'
import { firstWorkTool } from '@/lib/onboarding/work-tools'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import { selectAll, selectCount, selectMany } from '@/supabase/supabase-helpers'
import { PAID_APP_PARAM } from '@/lib/apps/types'
import { RUN_COMPLETION_EVENTS, type UserRow, type WorkspaceRow } from './discovery'

type Client = SupabaseClient<Database>

// The Rerun Academy videos the trial's emails link: building a first coworker, an outreach one.
const ACADEMY_FIRST_COWORKER_URL = 'https://www.youtube.com/watch?v=4xhNC4LXwNw'
const ACADEMY_OUTREACH_COWORKER_URL = 'https://www.youtube.com/watch?v=QjsCTyKBfSk'

// Rerun's page on Trustpilot, where a customer writes their review.
const TRUSTPILOT_REVIEW_URL = 'https://www.trustpilot.com/evaluate/rerun.build'

// Rerun's own pages for agencies: the white label, a call that is never required, and the two Academy
// videos the agency emails are built around.
const AGENCY_LINKS = {
    whiteLabel: 'https://rerun.build/white-label',
    call: 'https://cal.com/rerun/agences',
    whiteLabelVideo: 'https://www.youtube.com/watch?v=7ej7y-Ah6h8',
    rebuildVideo: 'https://www.youtube.com/watch?v=bbfZGcX_78s',
} as const

export type DeliverInput = {
    candidate: LifecycleCandidate
    snapshot: LifecycleSnapshot
    user: UserRow
    workspace: WorkspaceRow | undefined
    agentName: string | null
    now: Date
}

export type DeliverResult = { sent: true } | { sent: false; reason: string }

// Whole days, which is the only granularity these emails ever speak in.
function relativeLabel(from: Date, now: Date, t: EmailTranslator): string {
    const hours = Math.max(1, Math.round((now.getTime() - from.getTime()) / (60 * 60_000)))
    if (hours < 24) return t('agentIdle.createdHoursAgo', { count: hours })
    const days = Math.round(hours / 24)
    return days === 1 ? t('agentIdle.createdYesterday') : t('agentIdle.createdDaysAgo', { count: days })
}

// A guess made before the archive exists: the bucket keeps it this long from upload, and the
// upload is the pause itself.
function keptUntilLabel(pausedAt: Date, locale: Locale): string {
    return emailDateLabel(new Date(pausedAt.getTime() + ARCHIVE_RETENTION_DAYS * 24 * 60 * 60_000), locale)
}

// Asked of Stripe at send time: nothing in the database says which kind of trial this is. A failed
// lookup answers `false`, whose copy ("add a card or the workspace is paused") is still true, only
// alarming, for someone who does have one.
async function trialHasCard(customerId: string | null): Promise<boolean> {
    if (!customerId) return false
    try {
        const [customer, subscriptions] = await Promise.all([stripe.customers.retrieve(customerId), stripe.subscriptions.list({ customer: customerId, status: 'trialing', limit: 5 })])
        const customerCard = !customer.deleted && !!customer.invoice_settings?.default_payment_method
        return customerCard || subscriptions.data.some(subscription => !!subscription.default_payment_method)
    } catch (err) {
        console.error('[lifecycle] could not read the payment method, sending the no-card notice', customerId, err)
        return false
    }
}

// The declined first charge, payable in one click from Stripe's own page, which is also where a
// 3-D Secure confirmation happens.
async function openInvoiceUrl(customerId: string | null): Promise<string | null> {
    if (!customerId) return null
    try {
        const invoices = await stripe.invoices.list({ customer: customerId, status: 'open', limit: 1 })
        return invoices.data[0]?.hosted_invoice_url ?? null
    } catch (err) {
        console.error('[lifecycle] could not read the open invoice', customerId, err)
        return null
    }
}

// What the renewal will charge, tax and any discount included, quoted from Stripe's own preview of
// the next invoice. Undefined when it cannot be read: the email then states the date alone.
async function renewalAmountLabel(subscriptionId: string | null): Promise<string | undefined> {
    if (!subscriptionId) return undefined
    try {
        const invoice = await stripe.invoices.createPreview({ subscription: subscriptionId })
        return invoice.currency === PLAN_CURRENCY ? formatAmount(invoice.amount_due, invoice.currency) : undefined
    } catch (err) {
        console.error('[lifecycle] could not preview the renewal invoice', subscriptionId, err)
        return undefined
    }
}

// The plan as Stripe bills it right now, for an email that would be false on any other: a monthly
// plan that renews, neither cancelling nor paused. A failed read answers no, and the email waits.
async function isRenewingMonthly(subscriptionId: string | null): Promise<boolean> {
    if (!subscriptionId) return false
    try {
        const subscription = await stripe.subscriptions.retrieve(subscriptionId)
        return subscription.status === 'active' && !subscription.cancel_at_period_end && !subscription.pause_collection && intervalOfItems(subscription.items.data) === 'monthly'
    } catch (err) {
        console.error('[lifecycle] could not read the subscription', subscriptionId, err)
        return false
    }
}

function unsubscribeFor(candidate: LifecycleCandidate, appUrl: string): string | null {
    // An end-of-access notice carries no unsubscribe link. It is sent whatever the category
    // preference says, and offering a one-click opt-out that the ladder then ignores is a worse
    // answer than offering none: the footer then shows no link at all.
    if (LIFECYCLE_SEQUENCES[candidate.sequenceKey].mandatory) return null
    // The POST route reads `category`, so a one-click unsubscribe on an activation email leaves the
    // billing ones alone.
    return `${buildUnsubscribeUrl(candidate.userId, appUrl)}&category=${candidate.category}`
}

// Whole days, rounded up: an email that says "3 days" the moment 2.6 remain is not wrong, and one
// that says "0 days" is.
function daysUntil(deadline: Date, now: Date): number {
    return Math.max(1, Math.ceil((deadline.getTime() - now.getTime()) / (24 * 60 * 60_000)))
}

async function build(supabase: Client, input: DeliverInput, recipient: LifecycleRecipient, locale: Locale, brand: Brand): Promise<{ send: () => Promise<SendEmailResult> } | { skip: string }> {
    const { candidate, snapshot, workspace, agentName, now } = input
    const appUrl = brandAppUrl(brand)
    const to = { to: recipient.email, unsubscribeUrl: unsubscribeFor(candidate, appUrl), locale, brand }
    const t = emailTranslator(locale, brand.name)
    const dateLabel = (value: Date) => emailDateLabel(value, locale)
    const timeLabel = (value: Date) => emailTimeLabel(value, locale)
    const agentUrl = candidate.agentId ? `${appUrl}/?agent=${candidate.agentId}` : appUrl
    const billingUrl = `${appUrl}/?billing=1`
    // Asked for only once a case knows it sends, so a skipped candidate never costs a capture.
    const banner = (status: TeamStatus) => emailBoardBanner(supabase, candidate.workspaceId, status, BANNER_WARM_BACKGROUND_MS, brand)

    switch (candidate.sequenceKey) {
        case 'onboarding_resume': {
            const step = snapshot.onboardingStep === 'trial' || !snapshot.onboardingStep ? undefined : snapshot.onboardingStep
            return { send: () => sendOnboardingResumeEmail(to, { firstName: recipient.firstName, step, resumeUrl: appUrl, videoUrl: ACADEMY_FIRST_COWORKER_URL }) }
        }

        case 'card_abandoned_1h':
        case 'card_abandoned_24h': {
            if (snapshot.trialStartedAt || snapshot.subscriptionEntitled || snapshot.onboardingStep !== 'trial') return { skip: 'past the card screen' }
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            const reminder = candidate.sequenceKey === 'card_abandoned_1h'
            const actionUrl = reminder ? appUrl : actionLinkUrl(appUrl, 'trial', candidate.userId, candidate.workspaceId, now)
            return { send: () => sendCardAbandonedEmail(to, { variant: reminder ? 'reminder' : 'cardless', firstName: recipient.firstName, actionUrl }) }
        }

        case 'founder_note':
            if (!FOUNDER_SENDER || isWhiteLabel(brand)) return { skip: 'no founder writes here' }
            return { send: () => sendFounderNoteEmail(to, { firstName: recipient.firstName, videoUrl: ACADEMY_FIRST_COWORKER_URL }) }

        case 'switch_to_yearly': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            if (!(await isRenewingMonthly(workspace?.stripe_subscription_id ?? null))) return { skip: 'not a monthly plan that renews' }
            return { send: () => sendSwitchToYearlyEmail(to, { firstName: recipient.firstName, percent: yearlyDiscountPercent(), activeDays: activeDaysWithin(snapshot.activeDays, now, 30), billingUrl }) }
        }

        case 'referral_invite': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            if (!snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan to take the months off' }
            const link = await referralLinkOf(candidate.workspaceId, candidate.userId, appUrl)
            if (!link) return { skip: 'no account to name the link after' }
            return { send: () => sendReferralInviteEmail(to, { firstName: recipient.firstName, link, cap: REFERRAL_MONTHS_CAP, referralsUrl: `${appUrl}/?billing=referrals` }) }
        }

        case 'usage_review_3m':
        case 'usage_review_6m':
        case 'usage_review_9m':
        case 'usage_review_12m': {
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            if (!workspace || !snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan running' }
            const lifetime = snapshot.planInterval === 'lifetime'
            const [runs, highlight, link] = await Promise.all([
                successfulRunsSince(supabase, candidate.workspaceId, new Date(now.getTime() - USAGE_REVIEW_RUNS_MS)),
                usageHighlight(supabase, workspace, snapshot.planInterval === 'yearly'),
                // A lifetime deal earns no free months: no invoice to take them off.
                lifetime ? null : referralLinkOf(candidate.workspaceId, candidate.userId, appUrl),
            ])
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendUsageReviewEmail(to, candidate.sequenceKey, {
                        firstName: recipient.firstName,
                        months: USAGE_REVIEW_MONTHS[candidate.sequenceKey as UsageReviewKey],
                        runs,
                        coworkers: snapshot.agentCount > 0 ? snapshot.agentCount : undefined,
                        highlight: highlight ?? undefined,
                        actionUrl: highlight ? highlightUrl(appUrl, highlight) : appUrl,
                        referral: link ? { link, cap: REFERRAL_MONTHS_CAP } : undefined,
                        boardUrl,
                    }),
            }
        }

        case 'usage_drop': {
            if (!snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no plan running' }
            const answers = (workspace?.onboarding_answers ?? null) as Parameters<typeof recommendTemplates>[1]
            const [runs, recommended] = await Promise.all([
                successfulRunsSince(supabase, candidate.workspaceId, new Date(now.getTime() - USAGE_DROP_RUNS_MS)),
                loadRecommendCandidates(supabase).then(candidates => recommendTemplates(candidates, answers, { appUrl, now, useModel: false })),
            ])
            const pick = recommended.ok ? recommended.picks[0] : undefined
            const shownRuns = runs ? runs : undefined
            if (!shownRuns && !pick) return { skip: 'nothing to tell' }
            return { send: () => sendUsageDropEmail(to, { firstName: recipient.firstName, runs: shownRuns, idea: pick && { title: pick.title, line: pick.line, url: pick.url } }) }
        }

        case 'agency_white_label':
        case 'agency_white_label_followup':
        case 'agency_cancelled': {
            if (isWhiteLabel(brand)) return { skip: 'already under a brand of its own' }
            const variant = candidate.sequenceKey === 'agency_white_label' ? 'intro' : candidate.sequenceKey === 'agency_white_label_followup' ? 'followup' : 'cancelled'
            if (variant === 'cancelled' && !snapshot.subscriptionCancelAt) return { skip: 'cancellation withdrawn' }
            const videoUrl = variant === 'followup' ? AGENCY_LINKS.rebuildVideo : AGENCY_LINKS.whiteLabelVideo
            return { send: () => sendAgencyWhiteLabelEmail(to, { variant, firstName: recipient.firstName, videoUrl, whiteLabelUrl: AGENCY_LINKS.whiteLabel, callUrl: AGENCY_LINKS.call }) }
        }

        case 'trustpilot_invite':
            if (isWhiteLabel(brand)) return { skip: 'a review of Rerun has no place under another brand' }
            return { send: () => sendTrustpilotInviteEmail(to, { firstName: recipient.firstName, reviewUrl: TRUSTPILOT_REVIEW_URL }) }

        case 'agent_recommendations': {
            const answers = (workspace?.onboarding_answers ?? null) as Parameters<typeof recommendTemplates>[1]
            const candidates = await loadRecommendCandidates(supabase)
            const result = await recommendTemplates(candidates, answers, { appUrl, now })
            if (!result.ok) return { skip: 'no solid recommendation' }
            const company = answers as { company_name?: string; company_url?: string } | null

            // The cards are captured here rather than left to the reader's mail client: a cold
            // screenshot takes seconds, and an image proxy that gives up leaves a hole in the
            // message. A pick whose capture did not come back travels without one and the email
            // draws its text row instead.
            const ready = await warmTemplateEmailCards(result.picks.map(pick => pick.imageUrl))
            const templates = result.picks.map(pick => (ready.has(pick.imageUrl) ? pick : { ...pick, imageUrl: undefined }))

            return {
                send: () =>
                    sendAgentRecommendationsEmail(to, {
                        companyName: company?.company_name ?? null,
                        websiteDomain: hostnameOf(company?.company_url),
                        templates,
                        browseUrl: appUrl,
                    }),
            }
        }

        case 'agent_idle': {
            const agent = snapshot.idleAgents.find(entry => entry.id === candidate.agentId)
            if (!agent) return { skip: 'coworker no longer idle' }
            const boardUrl = await banner({ [agent.id]: 'idle' })
            return { send: () => sendAgentIdleEmail(to, { agentName: agent.name, createdLabel: relativeLabel(agent.at, now, t), agentUrl, boardUrl }) }
        }

        case 'connect_tool': {
            if (snapshot.stepsDone.has('work_tool')) return { skip: 'a work tool is connected' }
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendConnectToolEmail(to, {
                        agentName: snapshot.firstAgent?.name ?? t('teamInvite.fallbackAgent'),
                        toolName: firstWorkTool(workspace?.onboarding_answers) ?? undefined,
                        connectUrl: `${appUrl}/?panel=vault`,
                        videoUrl: ACADEMY_OUTREACH_COWORKER_URL,
                        dayOnUs: trialDayOnUs(snapshot, workspace, 'work_tool'),
                        boardUrl,
                    }),
            }
        }

        case 'team_invite': {
            if (snapshot.stepsDone.has('invite') || snapshot.memberCount > 1) return { skip: 'the team is in' }
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendTeamInviteEmail(to, {
                        workspaceName: workspace?.name ?? t('common.yourWorkspace'),
                        agentName: snapshot.firstAgent?.name ?? t('teamInvite.fallbackAgent'),
                        inviteUrl: `${appUrl}/?members=1`,
                        dayOnUs: trialDayOnUs(snapshot, workspace, 'invite'),
                        boardUrl,
                    }),
            }
        }

        case 'automate_agent': {
            if (!candidate.agentId || !agentName) return { skip: 'no coworker' }
            const boardUrl = await banner({ [candidate.agentId]: 'working' })
            return { send: () => sendAutomateAgentEmail(to, { agentName, scheduleUrl: `${agentUrl}&tab=scheduled`, boardUrl }) }
        }

        case 'trial_ended': {
            if (!snapshot.trialEndsAt) return { skip: 'no trial' }
            const reason = snapshot.trialPaymentFailed ? 'payment_failed' : 'no_card'
            const invoiceUrl = reason === 'payment_failed' ? await openInvoiceUrl(workspace?.stripe_customer_id ?? null) : null
            // A trial without a card is often a phone's, which sells nothing: the link pays on the web,
            // for this workspace, without signing in first.
            const payUrl = invoiceUrl ?? (reason === 'no_card' ? actionLinkUrl(appUrl, 'checkout', candidate.userId, candidate.workspaceId, now) : billingUrl)
            // Each counted the way the teardown counts it, so the time in the email is the time
            // that will be honoured: a day from the declined charge of a trial that never paid, or two
            // hours from this send and not from the trial's end date, even if this email is going out late.
            const declinedAt = reason === 'payment_failed' && workspace?.payment_failed_at ? new Date(workspace.payment_failed_at) : null
            const pausedAt = declinedAt ? paymentFailedPauseAt({ declinedAt, firstPaidAt: null, everPaid: false }) : new Date(now.getTime() + BOX_DELETION_GRACE_MS)
            const boardUrl = await banner('offline')
            return {
                send: () =>
                    sendTrialEndedEmail(to, {
                        reason,
                        workspaceName: workspace?.name ?? null,
                        trialEndedLabel: dateLabel(snapshot.trialEndsAt as Date),
                        pausedLabel: timeLabel(pausedAt),
                        keptUntilLabel: keptUntilLabel(pausedAt, locale),
                        // Left out entirely for a workspace that produced nothing: three zeros make
                        // a worse case for coming back than saying nothing.
                        summary: snapshot.successfulRuns > 0 ? { agents: snapshot.agentCount, runs: snapshot.successfulRuns } : undefined,
                        billingUrl: payUrl,
                        boardUrl,
                    }),
            }
        }

        case 'trial_ending_2h': {
            if (!snapshot.trialEndsAt) return { skip: 'no trial' }
            if (snapshot.trialEndsAt <= now) return { skip: 'trial already over' }
            const trialEndsAt = snapshot.trialEndsAt
            const hasCard = await trialHasCard(workspace?.stripe_customer_id ?? null)
            // `trial_ended` goes out on the first sweep after the deadline and the grace runs from
            // that send, so this is the earliest the workspace can be paused.
            const pausedAt = new Date(trialEndsAt.getTime() + BOX_DELETION_GRACE_MS)
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendTrialFinalNoticeEmail(to, {
                        hasCard,
                        workspaceName: workspace?.name ?? null,
                        trialEndsLabel: timeLabel(trialEndsAt),
                        pausedLabel: timeLabel(pausedAt),
                        keptUntilLabel: keptUntilLabel(pausedAt, locale),
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'trial_ending_3d': {
            if (!snapshot.trialEndsAt) return { skip: 'no trial' }
            if (snapshot.trialEndsAt <= now) return { skip: 'trial already over' }
            const trialEndsAt = snapshot.trialEndsAt
            // With a card this is the reminder the card screen promises: the first charge, its time and its amount.
            const hasCard = await trialHasCard(workspace?.stripe_customer_id ?? null)
            const amountLabel = hasCard ? await renewalAmountLabel(workspace?.stripe_subscription_id ?? null) : undefined
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendTrialEndingEmail(to, {
                        workspaceName: workspace?.name ?? null,
                        trialEndsLabel: dateLabel(trialEndsAt),
                        daysLeft: daysUntil(trialEndsAt, now),
                        keptUntilLabel: keptUntilLabel(new Date(trialEndsAt.getTime() + BOX_DELETION_GRACE_MS), locale),
                        billingUrl: hasCard ? billingUrl : actionLinkUrl(appUrl, 'checkout', candidate.userId, candidate.workspaceId, now),
                        hasCard,
                        chargeLabel: timeLabel(trialEndsAt),
                        amountLabel,
                        boardUrl,
                    }),
            }
        }

        case 'subscription_ending_7d':
        case 'subscription_ending_3d':
        case 'subscription_ending_24h': {
            // The rung fired on a date the discovery pass read; a cancellation undone since is the
            // one thing worth re-checking, and it makes the whole email false.
            if (!snapshot.subscriptionCancelAt) return { skip: 'cancellation withdrawn' }
            const endsAt = snapshot.subscriptionCancelAt
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendSubscriptionEndingEmail(to, candidate.sequenceKey, {
                        workspaceName: workspace?.name ?? null,
                        endsLabel: dateLabel(endsAt),
                        // Measured, not taken from the rung's name. A cancellation scheduled five
                        // days out opens the seven-day rung immediately, and a subject reading
                        // "in 7 days" over a date five days away is a contradiction the reader
                        // sees at a glance.
                        daysLeft: daysUntil(endsAt, now),
                        // A paid account is archived as soon as its subscription is over.
                        keptUntilLabel: keptUntilLabel(endsAt, locale),
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'workspace_archive_expiring': {
            if (!snapshot.pausedArchive || !snapshot.boxesArchivedAt) return { skip: 'not paused' }
            const archive = snapshot.pausedArchive
            const boardUrl = await banner('offline')
            return {
                send: () =>
                    sendArchiveExpiringEmail(to, {
                        workspaceName: workspace?.name ?? null,
                        pausedLabel: dateLabel(archive.archivedAt),
                        deletionLabel: dateLabel(archive.expiresAt),
                        agentCount: snapshot.agentCount,
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'more_time': {
            const facts = await loadMoreTimeFacts(supabase, candidate.workspaceId, candidate.userId)
            if (!facts || !isMoreTimeOffered(facts, now)) return { skip: 'offer no longer applies' }
            // The getting-started row can outlive a card removed since; the email promises no charge until the end.
            if (!(await trialHasCard(workspace?.stripe_customer_id ?? null))) return { skip: 'no card on the trial' }
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendMoreTimeEmail(to, {
                        agentName: snapshot.firstAgent?.name ?? t('teamInvite.fallbackAgent'),
                        days: MORE_TIME_DAYS,
                        claimUrl: actionLinkUrl(appUrl, 'more_time', candidate.userId, candidate.workspaceId, now),
                        boardUrl,
                    }),
            }
        }

        case 'connect_ai': {
            if (snapshot.stepsDone.has('ai_provider')) return { skip: 'AI already plugged in' }
            const firstCoworker = await firstCoworkerName(supabase, candidate.workspaceId)
            const boardUrl = await banner('idle')
            return {
                send: () =>
                    sendConnectAiEmail(to, {
                        agentName: firstCoworker ?? t('teamInvite.fallbackAgent'),
                        connectUrl: `${appUrl}/?panel=ai_providers`,
                        dayOnUs: trialDayOnUs(snapshot, workspace, 'ai_provider'),
                        boardUrl,
                    }),
            }
        }

        case 'workspace_paused': {
            if (!snapshot.boxesArchivedAt) return { skip: 'not paused' }
            const pausedAt = snapshot.boxesArchivedAt
            const boardUrl = await banner('offline')
            return {
                send: () =>
                    sendWorkspacePausedEmail(to, {
                        workspaceName: workspace?.name ?? null,
                        pausedLabel: dateLabel(pausedAt),
                        keptUntilLabel: keptUntilLabel(pausedAt, locale),
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'pause_resuming_3d': {
            // Read again from the row: a pause resumed early or a cancellation since makes the email false.
            if (!workspace?.pause_ends_at || !workspace.pause_starts_at) return { skip: 'no longer paused' }
            if (snapshot.subscriptionCancelAt || !snapshot.subscriptionPaid) return { skip: 'not coming back' }
            const backAt = new Date(workspace.pause_ends_at)
            if (backAt <= now) return { skip: 'pause already over' }
            const amountLabel = await renewalAmountLabel(workspace.stripe_subscription_id)
            const boardUrl = await banner('offline')
            return {
                send: () =>
                    sendPauseResumingEmail(to, {
                        workspaceName: workspace.name,
                        backLabel: dateLabel(backAt),
                        daysLeft: daysUntil(backAt, now),
                        amountLabel,
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'renewal_reminder_7d': {
            // The plan may have been cancelled or lapsed since the request: a reminder about a
            // renewal that will not happen is the one thing this email must never say.
            if (!snapshot.subscriptionPaid || snapshot.subscriptionCancelAt) return { skip: 'no longer renewing' }
            if (!workspace?.current_period_end) return { skip: 'no renewal date' }
            const renewsAt = new Date(workspace.current_period_end)
            if (renewsAt <= now) return { skip: 'renewal already passed' }
            const amountLabel = await renewalAmountLabel(workspace.stripe_subscription_id)
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendRenewalReminderEmail(to, {
                        workspaceName: workspace.name,
                        renewsLabel: dateLabel(renewsAt),
                        daysLeft: daysUntil(renewsAt, now),
                        amountLabel,
                        billingUrl,
                        boardUrl,
                    }),
            }
        }

        case 'trial_started':
        case 'payment_failed':
            return { skip: 'sent inline, never from the sweeper' }
    }
}

// The usage drop counts the runs of the month.
const USAGE_DROP_RUNS_MS = 30 * 24 * 60 * 60_000

// The quarterly review counts the runs of the quarter it closes.
const USAGE_REVIEW_RUNS_MS = 90 * 24 * 60 * 60_000

// Undefined when the count cannot be read: the email then leaves the line out.
async function successfulRunsSince(supabase: Client, workspaceId: number, since: Date): Promise<number | undefined> {
    const { data, error } = await selectCount(supabase, 'notifications', { workspace_id: workspaceId, created_at: { gte: since.toISOString() }, agent_id: { notNull: true }, event: RUN_COMPLETION_EVENTS, kind: 'done' })
    if (error) console.error('[lifecycle] could not count the runs', workspaceId, error)
    return error || data === null ? undefined : data
}

// The share of its disk the machine uses. Read through a dynamic import: only Rerun Cloud reads a
// machine, its module is no part of this task's static graph, and a read that fails leaves storage out.
async function diskShareOf(workspaceId: number): Promise<number | null> {
    try {
        const { readMachine } = await import('@rerun/cloud/engines')
        const machine = await readMachine(workspaceId)
        return machine?.usedDiskGib != null && machine.diskGib > 0 ? machine.usedDiskGib / machine.diskGib : null
    } catch (err) {
        console.error('[lifecycle] could not read the machine', workspaceId, err)
        return null
    }
}

async function usageHighlight(supabase: Client, workspace: WorkspaceRow, yearly: boolean): Promise<UsageHighlight | null> {
    const [diskShare, apps] = await Promise.all([diskShareOf(workspace.id), selectAll(supabase, 'workspace_apps', ['app_slug', 'slots'] as const, { workspace_id: workspace.id }, { column: 'app_slug' })])
    if (apps.error) console.error('[lifecycle] could not read the app slots', workspace.id, apps.error)
    const slotsOf = (slug: string) => (apps.data ?? []).find(row => row.app_slug === slug)?.slots ?? 0
    const kind = usageHighlightOf({
        diskShare,
        storageOffered: isStoragePackOffered(workspace),
        // An unread slot count must not offer what the workspace may already have.
        appsOffered: !apps.error && arePaidAppsOffered(workspace),
        linkedinSlots: slotsOf('linkedin'),
        whatsappSlots: slotsOf('whatsapp'),
    })
    if (!kind) return null
    const prices = PLAN_PRICES_CENTS[yearly ? 'yearly' : 'monthly']
    if (kind === 'storage') return { kind, percent: Math.round((diskShare ?? 0) * 100), gb: STORAGE_PACK_GIB, price: formatAmount(prices.storage_pack, PLAN_CURRENCY), perYear: yearly }
    return { kind, price: formatAmount(kind === 'linkedin' ? prices.linkedin_slot : prices.whatsapp_slot, PLAN_CURRENCY), perYear: yearly }
}

function highlightUrl(appUrl: string, highlight: UsageHighlight): string {
    return highlight.kind === 'storage' ? `${appUrl}/?billing=storage` : `${appUrl}/?${PAID_APP_PARAM}=${highlight.kind}`
}

// The person's own link, minted now if they never opened Refer a friend: the code is named after them.
async function referralLinkOf(workspaceId: number, userId: string, appUrl: string): Promise<string | null> {
    const user = await userById(userId)
    if (!user) return null
    return referralLink(appUrl, await ensureReferralCode(workspaceId, user))
}

async function firstCoworkerName(supabase: Client, workspaceId: number): Promise<string | null> {
    const { data } = await selectMany(supabase, 'agents', ['name'] as const, { workspace_id: workspaceId, kind: 'coworker' }, { column: 'created_at', ascending: true }, 1)
    return data?.[0]?.name ?? null
}

// Whether doing this step still adds a trial day, as the checklist says it.
function trialDayOnUs(snapshot: LifecycleSnapshot, workspace: WorkspaceRow | undefined, step: RewardedStepId): boolean {
    const trial = { startedAt: workspace?.trial_started_at ? new Date(workspace.trial_started_at) : null, endsAt: workspace?.trial_ends_at ? new Date(workspace.trial_ends_at) : null }
    return rewardsOf(snapshot.stepsDone, { running: workspace?.subscription_status === 'trialing', room: grantableTrialDays(trial, REWARDED_STEPS.length * DAYS_PER_STEP) })[step] === 'available'
}

// The survey stores whatever the analysis settled on, which is usually a full URL but can be the
// bare domain the person typed.
function hostnameOf(url: string | undefined): string | null {
    if (!url) return null
    try {
        return new URL(url.includes('://') ? url : `https://${url}`).hostname.replace(/^www\./, '')
    } catch {
        return null
    }
}

/**
 * Sends one candidate and records it. Recording happens whatever the outcome: a `failed` row keeps
 * its slot under the unique index, which is what stops a dead address being retried every tick.
 */
export async function deliverLifecycleEmail(supabase: Client, input: DeliverInput): Promise<DeliverResult> {
    const recipient = await loadRecipient(supabase, input.candidate.userId)
    if (!recipient) return { sent: false, reason: 'no address' }
    // Nothing is recorded: the address is read again on the next sweep, as for one with no address.
    if (input.candidate.category !== 'billing' && isTeamAddress(recipient.email)) return { sent: false, reason: 'team account' }

    const locale = await recipientLocale(supabase, input.candidate.userId, input.candidate.workspaceId)
    const brand = await workspaceBrand(input.candidate.workspaceId)
    const built = await build(supabase, input, recipient, locale, brand)
    if ('skip' in built) return { sent: false, reason: built.skip }

    const result = await built.send()
    if (!result.ok) {
        // A rate limit says nothing about this address, so recording it would spend the sequence
        // slot on a passing shortage. Leaving no row at all is what puts the candidate back in
        // front of the next sweep, fifteen minutes later.
        if (isRetriableFailure(result.error)) return { sent: false, reason: result.error }
        await recordLifecycleEmail(supabase, input.candidate, 'failed', { error: result.error })
        return { sent: false, reason: result.error }
    }
    if (result.skipped) return { sent: false, reason: 'no Resend key' }

    const outcome = await recordSent(supabase, input.candidate, result.id)
    if (outcome === 'duplicate') return { sent: false, reason: 'already recorded' }

    await captureServer(
        recipient.email,
        'lifecycle_email_sent',
        { sequence: input.candidate.sequenceKey, category: LIFECYCLE_SEQUENCES[input.candidate.sequenceKey].category },
        { uuid: result.id ? deterministicUuid(`lifecycle_email_sent:${result.id}`) : undefined },
    ).catch(err => console.error('[lifecycle] analytics capture failed', err))

    // The email is out, but without its row the next sweep picks the same candidate and sends it again.
    if (outcome === 'failed') return { sent: false, reason: 'delivered but not recorded, the next sweep may send it again' }
    return { sent: true }
}

// Tried twice: a passing database error is worth a second insert, since a missing row means a repeat email.
async function recordSent(supabase: Client, candidate: LifecycleCandidate, emailId: string | null) {
    const outcome = await recordLifecycleEmail(supabase, candidate, 'sent', { emailId })
    return outcome === 'failed' ? recordLifecycleEmail(supabase, candidate, 'sent', { emailId }) : outcome
}
