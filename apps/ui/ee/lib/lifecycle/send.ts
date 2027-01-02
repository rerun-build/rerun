// Delivery for one candidate. What the ladder could not settle is settled here: the recipient has
// to have an address, and the recommendation email rebuilds its list for real and backs out if the
// catalogue no longer has two solid picks for this account. The unique indexes on
// `lifecycle_emails` are what make a second attempt harmless.
//
// No 'server-only' anywhere in the import graph, see lib/email/client.ts.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { brandAppUrl } from '@/lib/brand/urls'
import { workspaceBrand } from '@/lib/brand/workspace'
import type { SendEmailResult } from '@/lib/email/client'
import { pausedArchiveExpiry } from '@/lib/archive/latest'
import { ARCHIVE_RETENTION_DAYS } from '@/lib/archive/retention'
import {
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
    sendOrganizationCheckoutAbandonedEmail,
    sendPauseResumingEmail,
    sendRenewalReminderEmail,
    sendSubscriptionEndingEmail,
    sendTeamInviteEmail,
    sendTrialEndedEmail,
    sendTrialEndingEmail,
    sendTrialFinalNoticeEmail,
    sendWorkspacePausedEmail,
} from '@/ee/lib/email/lifecycle-emails'
import { actionLinkUrl } from '@/ee/lib/billing/action-link'
import { CONSOLE_NEW_WORKSPACE, START_PATH } from '@/ee/lib/organizations/console-routes'
import { selectMany, selectMaybeSingle } from '@/supabase/supabase-helpers'
import { loadMoreTimeFacts, MORE_TIME_DAYS, moreTimeTier } from '@/ee/lib/billing/more-time'
import { stripe } from '@/ee/lib/billing/stripe'
import { formatAmount, isWhiteLabel, type Brand } from '@rerun/contracts'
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
import { loadRecommendCandidates, recommendTemplates, type TemplateCandidate } from '@/lib/templates/recommend'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { reportLifecycleEmailSent } from './analytics'
import type { LifecycleCandidate, LifecycleSnapshot } from './decide'
import { loadRecipient, type LifecycleRecipient } from './recipient'
import { LIFECYCLE_SEQUENCES } from './sequences'
import { buildCustomerEmail } from './send-customers'
import { recordLifecycleEmail } from './store'
import { DAYS_PER_STEP, REWARDED_STEPS, rewardsOf, type RewardedStepId } from '@/lib/onboarding/getting-started'
import { firstWorkTool } from '@/lib/onboarding/work-tools'
import { grantableTrialDays } from '@/lib/onboarding/trial-extension'
import type { UserRow, WorkspaceRow } from './discovery'

type Client = SupabaseClient<Database>

// The Rerun Academy videos the trial's emails link: building a first coworker, an outreach one.
const ACADEMY_FIRST_COWORKER_URL = 'https://www.youtube.com/watch?v=4xhNC4LXwNw'
const ACADEMY_OUTREACH_COWORKER_URL = 'https://www.youtube.com/watch?v=QjsCTyKBfSk'

export type DeliverInput = {
    candidate: LifecycleCandidate
    snapshot: LifecycleSnapshot
    user: UserRow
    workspace: WorkspaceRow | undefined
    agentName: string | null
    now: Date
    // The template catalogue, shared by a sweep; read on its own when absent.
    templates?: () => Promise<TemplateCandidate[]>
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

// Whether the trial's first charge has a card to go on. Unknown (null) when Stripe could not be read:
// the email is left for the next sweep rather than telling someone with a card that their workspace
// will be paused, or someone without one that they will be charged.
async function trialHasCard(customerId: string | null): Promise<boolean | null> {
    if (!customerId) return false
    try {
        const [customer, subscriptions] = await Promise.all([stripe.customers.retrieve(customerId), stripe.subscriptions.list({ customer: customerId, status: 'trialing', limit: 5 })])
        const customerCard = !customer.deleted && !!customer.invoice_settings?.default_payment_method
        return customerCard || subscriptions.data.some(subscription => !!subscription.default_payment_method)
    } catch (err) {
        console.error('[lifecycle] could not read the payment method, trying again on the next sweep', customerId, err)
        return null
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
        return formatAmount(invoice.amount_due, invoice.currency)
    } catch (err) {
        console.error('[lifecycle] could not preview the renewal invoice', subscriptionId, err)
        return undefined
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
            if (snapshot.trialStartedAt || snapshot.trialEndsAt || snapshot.subscriptionEntitled || snapshot.onboardingStep !== 'trial') return { skip: 'past the card screen' }
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            const reminder = candidate.sequenceKey === 'card_abandoned_1h'
            const actionUrl = reminder ? appUrl : actionLinkUrl(appUrl, 'trial', candidate.userId, candidate.workspaceId, now)
            return { send: () => sendCardAbandonedEmail(to, { variant: reminder ? 'reminder' : 'cardless', actionUrl }) }
        }

        case 'organization_checkout_1h':
        case 'organization_checkout_24h': {
            const checkout = snapshot.organizationCheckout
            if (!checkout) return { skip: 'no checkout left' }
            if (isWhiteLabel(brand)) return { skip: 'nothing sold under this brand' }
            // Read again: the trial may have started since the sweep read the organizations.
            const settled = checkout.organizationId === null ? await ownsOrganization(supabase, candidate.userId) : await hasStartedPlan(supabase, checkout.organizationId)
            if (settled !== false) return { skip: settled ? 'organization open' : 'organization unknown' }
            const actionUrl = checkout.organizationId === null
                ? `${appUrl}${START_PATH}?${new URLSearchParams({ name: checkout.name, workspaces: String(checkout.workspaces) })}`
                : `${appUrl}${CONSOLE_NEW_WORKSPACE}`
            const variant = candidate.sequenceKey === 'organization_checkout_1h' ? 'reminder' : 'lastCall'
            return { send: () => sendOrganizationCheckoutAbandonedEmail(to, { variant, organizationName: checkout.name, clientName: checkout.clientName, actionUrl }) }
        }

        case 'founder_note':
            if (!FOUNDER_SENDER || isWhiteLabel(brand)) return { skip: 'no founder writes here' }
            return { send: () => sendFounderNoteEmail(to, { firstName: recipient.firstName, videoUrl: ACADEMY_FIRST_COWORKER_URL }) }

        case 'agent_recommendations': {
            const answers = (workspace?.onboarding_answers ?? null) as Parameters<typeof recommendTemplates>[1]
            const candidates = await loadRecommendCandidates(supabase)
            const result = await recommendTemplates(candidates, answers, { appUrl, now, region: await workspaceAiRegion(candidate.workspaceId) })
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
            // A store's declined renewal is paid again in the store, which the Billing page names: an open
            // Stripe invoice the workspace may still carry from before is not this trial's.
            const invoiceUrl = reason === 'payment_failed' && !snapshot.storeBilled ? await openInvoiceUrl(workspace?.stripe_customer_id ?? null) : null
            // A trial without a card is often a phone's: the link pays on the web, for this workspace,
            // without signing in first. A store's trial that lapsed is over, so the web may sell it.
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
            if (hasCard === null) return { skip: 'payment method unknown' }
            // Two hours before the charge, someone with a card has nothing left to do: only a trial
            // without one hears from it.
            if (hasCard) return { skip: 'card on file' }
            // `trial_ended` goes out on the first sweep after the deadline and the grace runs from
            // that send, so this is the earliest the workspace can be paused.
            const pausedAt = new Date(trialEndsAt.getTime() + BOX_DELETION_GRACE_MS)
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendTrialFinalNoticeEmail(to, {
                        workspaceName: workspace?.name ?? null,
                        trialEndsLabel: timeLabel(trialEndsAt),
                        pausedLabel: timeLabel(pausedAt),
                        keptUntilLabel: keptUntilLabel(pausedAt, locale),
                        // Only a trial without a card hears from it, often a phone's: the link pays
                        // on the web without signing in first, like the email of the day before.
                        billingUrl: actionLinkUrl(appUrl, 'checkout', candidate.userId, candidate.workspaceId, now),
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
            if (hasCard === null) return { skip: 'payment method unknown' }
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
            // Cancelled during its pause, the workspace is already archived: kept until that archive expires.
            const archiveExpiry = snapshot.pauseStartsAt && snapshot.pauseStartsAt <= now ? await pausedArchiveExpiry(supabase, candidate.workspaceId) : null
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
                        keptUntilLabel: archiveExpiry ? emailDateLabel(archiveExpiry, locale) : keptUntilLabel(endsAt, locale),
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
            const tier = facts && moreTimeTier(facts, now)
            if (!tier) return { skip: 'offer no longer applies' }
            // The getting-started row can outlive a card removed since; the email promises no charge until the end.
            if ((await trialHasCard(workspace?.stripe_customer_id ?? null)) !== true) return { skip: 'no card on the trial' }
            const boardUrl = await banner('working')
            return {
                send: () =>
                    sendMoreTimeEmail(to, {
                        light: tier === 'light',
                        agentName: snapshot.firstAgent?.name ?? t('teamInvite.fallbackAgent'),
                        days: MORE_TIME_DAYS,
                        claimUrl: actionLinkUrl(appUrl, 'more_time', candidate.userId, candidate.workspaceId, now),
                        boardUrl,
                    }),
            }
        }

        case 'connect_ai': {
            if (snapshot.stepsDone.has('ai_provider')) return { skip: 'AI already plugged in' }
            const boardUrl = await banner('idle')
            return {
                send: () =>
                    sendConnectAiEmail(to, {
                        agentName: snapshot.firstAgent?.name ?? t('teamInvite.fallbackAgent'),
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

        case 'switch_to_yearly':
        case 'referral_invite':
        case 'usage_review_3m':
        case 'usage_review_6m':
        case 'usage_review_9m':
        case 'usage_review_12m':
        case 'usage_drop':
        case 'agency_white_label':
        case 'agency_cancelled':
        case 'trustpilot_invite':
            return buildCustomerEmail(supabase, candidate.sequenceKey, { snapshot, workspace, now, recipient, to, appUrl, billingUrl, brand, banner, templates: input.templates ?? (() => loadRecommendCandidates(supabase)) })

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
            if (workspace?.pause_ends_at && Date.parse(workspace.pause_ends_at) > now.getTime()) return { skip: 'paused' }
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

// Not `ownedOrganization` of the sign-up service: it is server-only, and this module runs in Trigger.dev.
// Null when it cannot be read: the email waits for the next sweep rather than reaching an agency that paid.
async function ownsOrganization(supabase: Client, userId: string): Promise<boolean | null> {
    const { data, error } = await selectMany(supabase, 'organization_members', ['organization_id'] as const, { user_id: userId, role: 'owner' }, undefined, 1)
    if (error) {
        console.error('[lifecycle] could not read the organizations of', userId, error)
        return null
    }
    return (data?.length ?? 0) > 0
}

// An organization deleted since counts as settled: there is nothing left to come back to.
async function hasStartedPlan(supabase: Client, organizationId: string): Promise<boolean | null> {
    const { data, error } = await selectMaybeSingle(supabase, 'organizations', ['stripe_subscription_id'] as const, { id: organizationId })
    if (error) {
        console.error('[lifecycle] could not read the plan of organization', organizationId, error)
        return null
    }
    return !data || data.stripe_subscription_id !== null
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

// Nothing is recorded for a skip: the address is read again on the next sweep.
async function prepare(supabase: Client, input: DeliverInput): Promise<{ email: string; send: () => Promise<SendEmailResult> } | { skip: string }> {
    const recipient = await loadRecipient(supabase, input.candidate.userId)
    if (!recipient) return { skip: 'no address' }
    if (input.candidate.category !== 'billing' && isTeamAddress(recipient.email)) return { skip: 'team account' }

    const locale = await recipientLocale(supabase, input.candidate.userId, input.candidate.workspaceId)
    const brand = await workspaceBrand(input.candidate.workspaceId)
    const built = await build(supabase, input, recipient, locale, brand)
    return 'skip' in built ? built : { email: recipient.email, send: built.send }
}

// Why this candidate would get nothing, null when the email would go out. Sends and records nothing.
export async function lifecycleSkipReason(supabase: Client, input: DeliverInput): Promise<string | null> {
    const prepared = await prepare(supabase, input)
    return 'skip' in prepared ? prepared.skip : null
}

/**
 * Sends one candidate and records it. Recording happens whatever the outcome: a `failed` row keeps
 * its slot under the unique index, which is what stops a dead address being retried every tick.
 */
export async function deliverLifecycleEmail(supabase: Client, input: DeliverInput): Promise<DeliverResult> {
    const prepared = await prepare(supabase, input)
    if ('skip' in prepared) return { sent: false, reason: prepared.skip }
    const result = await prepared.send()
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

    await reportLifecycleEmailSent(prepared.email, input.candidate.sequenceKey, result.id, input.candidate.workspaceId)

    // The email is out, but without its row the next sweep picks the same candidate and sends it again.
    if (outcome === 'failed') return { sent: false, reason: 'delivered but not recorded, the next sweep may send it again' }
    return { sent: true }
}

// Tried twice: a passing database error is worth a second insert, since a missing row means a repeat email.
async function recordSent(supabase: Client, candidate: LifecycleCandidate, emailId: string | null) {
    const outcome = await recordLifecycleEmail(supabase, candidate, 'sent', { emailId })
    return outcome === 'failed' ? recordLifecycleEmail(supabase, candidate, 'sent', { emailId }) : outcome
}
