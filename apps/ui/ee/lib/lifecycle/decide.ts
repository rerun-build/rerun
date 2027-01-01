import type { EmailCategory } from '@/lib/notifications/prefs'
import { addMonths } from '@/ee/lib/billing/cancel-flow'
import { moreTimeOpensAt, moreTimeTier } from '@/ee/lib/billing/more-time'
import { isInactive } from '@/lib/notifications/marketing-audience'
import { isTemplateApproved } from '@/lib/whatsapp/templates'
import { MORE_TIME_MESSAGES, SLOT_WINDOW_MS } from '@/lib/whatsapp/trial-sequence-decide'
import { activeDaysWithin, isUsageDropping } from './activity'
import { subjectEmailAt, type TrialCalendarFacts } from './trial-calendar'
import {
    ACTIVATION_SEQUENCES,
    AGENCY_CANCELLED_AFTER_MS,
    AGENCY_WHITE_LABEL_AFTER_MS,
    ARCHIVE_EXPIRING_LEAD_MS,
    CONNECT_AI_AFTER_MS,
    FOLLOW_UP_AFTER_MS,
    FOUNDER_NOTE_AFTER_MS,
    LIFECYCLE_DAILY_CAP_MS,
    LIFECYCLE_LADDER,
    LIFECYCLE_SEQUENCES,
    LIFETIME_QUIET_MS,
    MARKETING_WEEK_MS,
    MARKETING_WEEKLY_CAP,
    PAUSE_RESUMING_LEAD_MS,
    REFERRAL_INVITE_ACTIVE_DAYS,
    REFERRAL_INVITE_AFTER_MS,
    SUBSCRIPTION_ENDING_LEADS,
    SWITCH_TO_YEARLY_ACTIVE_DAYS,
    SWITCH_TO_YEARLY_AFTER_MS,
    TRIAL_ENDING_LEAD_MS,
    TRIAL_FINAL_NOTICE_LEAD_MS,
    TRIAL_MARKETING_CAP,
    TRUSTPILOT_ACTIVE_DAYS,
    TRUSTPILOT_ACTIVE_WINDOW_DAYS,
    TRUSTPILOT_AFTER_SECOND_PAYMENT_MS,
    TRUSTPILOT_LIFETIME_AFTER_MS,
    TRUSTPILOT_QUIET_MS,
    TRUSTPILOT_YEARLY_AFTER_MS,
    USAGE_DROP_EVERY_MS,
    USAGE_DROP_PAYING_FOR_MS,
    USAGE_REVIEW_MONTHS,
    type LifecycleSequenceKey,
} from './sequences'

// `runs` is only carried for the agents the automation nudge is about.
export type LifecycleAgent = { id: string; name: string; at: Date; runs?: number }

// The archive a paused workspace sits on: the latest one that completed.
export type LifecycleArchive = { archivedAt: Date; expiresAt: Date }

// `organizationId`: null on a form left before organizations opened without a card.
export type LifecycleOrganizationCheckout = { startedAt: Date; name: string; workspaces: number; organizationId: string | null; clientName: string | null; planStarted: boolean }

export type LifecycleSend = { sequenceKey: LifecycleSequenceKey; agentId: string | null; sentAt: Date; recipientId: string }

// Everything the ladder needs about one recipient, already resolved: no client, no promises, so a
// test builds one object literal and the rules stay readable in one screen.
export type LifecycleSnapshot = TrialCalendarFacts & {
    userId: string
    workspaceId: number
    // Whether this account is the workspace's earliest member. What the workspace as a whole is doing,
    // its trial and its team, is told to one person only; the others hear about their agents.
    isFounder: boolean
    // The plan was sold by the mobile app's store, which reminds of its own trial and renewals and is
    // where the subscription is changed, cancelled or paid again (STRIPE_ONLY_SEQUENCES).
    storeBilled: boolean
    signedUpAt: Date | null
    // The latest sign of life, web or mobile (see `lastActiveAt`). Marketing skips the inactive.
    lastActiveAt: Date | null
    onboardingCompletedAt: Date | null
    // The step of the sign-up its founder stands on while it is unfinished.
    onboardingStep: 'industry' | 'team' | 'view' | 'trial' | 'engine' | null
    // When the card screen of the trial first showed, for a sign-up that reached it.
    cardScreenShownAt: Date | null
    trialStartedAt: Date | null
    trialEndsAt: Date | null
    subscriptionEntitled: boolean
    // The trial is over and nothing was ever paid: cancelled for want of a card, or its first charge
    // declined. See `isTrialLapsed`.
    trialLapsed: boolean
    // The lapse is a declined first charge rather than a missing card. Changes the copy, not the rule.
    trialPaymentFailed: boolean
    // Entitled and past the trial, so this account has a plan to lose rather than an essai to
    // convert. What separates the `subscription_ending_*` rungs from the trial ones.
    subscriptionPaid: boolean
    // The first charge of the plan, and how the workspace pays for it: a Stripe plan billed by the
    // month or the year, or a lifetime deal. Null for a workspace with no paid plan.
    firstPaidAt: Date | null
    planInterval: 'monthly' | 'yearly' | 'lifetime' | null
    // When the lifetime deal was redeemed on this workspace, for a lifetime plan.
    lifetimeSince: Date | null
    // Whether this account builds for clients: a line of work that does (agency, freelance,
    // consultancy, software), and a sign of clients: two workspaces started or more, or "yes" to the
    // question of the onboarding.
    agencySignal: boolean
    // Whether the person runs or belongs to an organization, the white label's way in.
    inOrganization: boolean
    // The last payment of a new organization this person opened, with what they chose. Null when they
    // never opened one in the reminders' window.
    organizationCheckout: LifecycleOrganizationCheckout | null
    // When the end of the subscription was asked for, while it is set to end.
    cancelRequestedAt: Date | null
    // When the subscription is scheduled to end. Null means it renews, and the countdown rungs
    // have nothing to count down to.
    subscriptionCancelAt: Date | null
    // Set while the workspace is paused: its machine destroyed once its data-dir was archived.
    boxesArchivedAt: Date | null
    // The last charge Stripe declined, kept until a payment goes through.
    paymentFailedAt: Date | null
    pausedArchive: LifecycleArchive | null
    // The pause its owner chose in the cancel flow instead of leaving: from the end of the period paid
    // to the day billing resumes. Both null when no pause is set.
    pauseStartsAt: Date | null
    pauseEndsAt: Date | null
    // When the renewal reminder this person asked for from the cancel flow is due. Null when they
    // did not ask, or a colleague did: it goes to the one who asked.
    renewalReminderAt: Date | null
    memberCount: number
    agentCount: number
    // Successful runs across the workspace over the run scan window, which covers a whole trial.
    successfulRuns: number
    // Created, never ran. Oldest first.
    idleAgents: LifecycleAgent[]
    // The oldest coworker of the workspace, the one the trial's emails speak of.
    firstAgent: { id: string; name: string } | null
    // The days, `YYYY-MM-DD`, this person had the web app open on the workspace or the mobile app open.
    activeDays: ReadonlySet<string>
    // When the offer of the trial's last day was taken, if it was.
    moreTimeClaimedAt: Date | null
    // How many templates the deterministic shortlist would put in front of this account. The email
    // needs two; the send path recomputes it and can still back out.
    recommendationCount: number
    sent: LifecycleSend[]
    wantsProduct: boolean
    wantsBilling: boolean
}

export type LifecycleCandidate = {
    sequenceKey: LifecycleSequenceKey
    userId: string
    workspaceId: number
    agentId: string | null
    agentName: string | null
    category: EmailCategory
    urgent: boolean
}

// `delayMs` overrides the sequence's own, for a rung that reacts to two moments.
type Rung = { agentId: string | null; agentName: string | null; at: Date; delayMs?: number }

// Most sequences go once. A few come back: the renewal reminder answers a request, and the same person
// can ask again for a later renewal, so a send only covers the request it went out after; the notices
// of a pause cover the pause they went out in; the usage drop waits a month between two.
// The sweeper's clock and the one that dates a send are not the same: a reminder that went out a little
// before its window opened, by the other's reckoning, still counts.
const REMINDER_CLOCK_SKEW_MS = 60 * 60_000

function alreadySent(snapshot: LifecycleSnapshot, key: LifecycleSequenceKey, agentId: string | null, now: Date): boolean {
    // Once per archive: a notice about an earlier pause says nothing about the one in place now.
    if (key === 'workspace_archive_expiring') {
        const archivedAt = snapshot.pausedArchive?.archivedAt
        return !!archivedAt && snapshot.sent.some(sent => sent.sequenceKey === key && sent.sentAt >= archivedAt)
    }
    if (key === 'pause_resuming_3d') {
        const startsAt = snapshot.pauseStartsAt
        return !!startsAt && snapshot.sent.some(sent => sent.sequenceKey === key && sent.sentAt >= startsAt)
    }
    if (key === 'workspace_paused') {
        const pausedAt = snapshot.boxesArchivedAt
        return !!pausedAt && snapshot.sent.some(sent => sent.sequenceKey === key && sent.sentAt >= pausedAt)
    }
    // Once per end date: a trial pushed back since (a getting-started day, the offer of its last day,
    // the days of the cancel flow) is owed the reminder again before its new end.
    if (key === 'trial_ending_3d' || key === 'trial_ending_2h') {
        const lead = key === 'trial_ending_3d' ? TRIAL_ENDING_LEAD_MS : TRIAL_FINAL_NOTICE_LEAD_MS
        const opensAt = snapshot.trialEndsAt ? snapshot.trialEndsAt.getTime() - lead - REMINDER_CLOCK_SKEW_MS : null
        return snapshot.sent.some(sent => sent.sequenceKey === key && (opensAt === null || sent.sentAt.getTime() >= opensAt))
    }
    const scope = LIFECYCLE_SEQUENCES[key].scope
    // Comes back, but not within a month of the last one this person got.
    if (key === 'usage_drop') return snapshot.sent.some(sent => sent.sequenceKey === key && sent.recipientId === snapshot.userId && now.getTime() - sent.sentAt.getTime() < USAGE_DROP_EVERY_MS)
    if (key === 'renewal_reminder_7d') {
        const requestedFor = snapshot.renewalReminderAt
        return snapshot.sent.some(sent => sent.sequenceKey === key && sent.recipientId === snapshot.userId && !!requestedFor && sent.sentAt >= requestedFor)
    }
    // A person's own email is used up by what went to them alone: `sent` also carries what their
    // colleagues of the workspace got.
    if (scope === 'user') return snapshot.sent.some(sent => sent.sequenceKey === key && sent.recipientId === snapshot.userId)
    return snapshot.sent.some(sent => sent.sequenceKey === key && (scope !== 'agent' || sent.agentId === agentId))
}

// Nothing stores how many invoices a plan paid: the second payment of a monthly plan is taken to be
// its first renewal, a month after `first_paid_at`, which a plan still billed then has gone through.
function trustpilotAt(snapshot: LifecycleSnapshot): Date | null {
    const since = customerSince(snapshot)
    if (!since) return null
    if (snapshot.planInterval === 'monthly') return new Date(addMonths(since, 1).getTime() + TRUSTPILOT_AFTER_SECOND_PAYMENT_MS)
    if (snapshot.planInterval === 'yearly') return new Date(since.getTime() + TRUSTPILOT_YEARLY_AFTER_MS)
    return new Date(since.getTime() + TRUSTPILOT_LIFETIME_AFTER_MS)
}

// Where a customer's months are counted from: the first payment of a plan, the redeem of a lifetime deal.
function customerSince(snapshot: Pick<LifecycleSnapshot, 'planInterval' | 'firstPaidAt' | 'lifetimeSince'>): Date | null {
    if (snapshot.planInterval === 'lifetime') return snapshot.lifetimeSince
    return snapshot.planInterval ? snapshot.firstPaidAt : null
}

// A paying customer the plan emails can speak to: the plan still renews, its last payment went
// through, its machine runs, and no pause chosen in the cancel flow is coming up or under way.
function isRenewingCustomer(snapshot: LifecycleSnapshot, now: Date): boolean {
    const pausing = !!snapshot.pauseEndsAt && now < snapshot.pauseEndsAt
    return snapshot.subscriptionPaid && !snapshot.trialPaymentFailed && !snapshot.boxesArchivedAt && !snapshot.subscriptionCancelAt && !pausing
}

// Oldest first, and ties broken on the id: a Trigger.dev retry has to pick the same agent as the
// attempt it is replacing, or the recipient gets two emails about two different agents.
function pickAgent(agents: LifecycleAgent[], snapshot: LifecycleSnapshot, key: LifecycleSequenceKey, now: Date): Rung | null {
    const eligible = agents.filter(agent => !alreadySent(snapshot, key, agent.id, now))
    if (eligible.length === 0) return null
    const chosen = eligible.reduce((best, agent) => {
        const delta = agent.at.getTime() - best.at.getTime()
        return delta < 0 || (delta === 0 && agent.id < best.id) ? agent : best
    })
    return { agentId: chosen.id, agentName: chosen.name, at: chosen.at }
}

// Only this person's own sends: `agent_idle` is scoped to the agent, and a colleague reminded about
// it does not use up this recipient's reminder.
function alreadyReminded(snapshot: LifecycleSnapshot): boolean {
    return snapshot.sent.some(sent => sent.recipientId === snapshot.userId && ACTIVATION_SEQUENCES.has(sent.sequenceKey))
}

// What only a Stripe plan is told, each with a button to the web's billing: the charge a trial is about
// to turn into, the countdown of a cancellation, the renewal reminder and the pause of the cancel flow,
// the three more days, the yearly plan and the referral months taken off an invoice. A store plan has
// none of these on the web. The end of its trial and the expiry of its archive still go out: they say
// the workspace is being paused, and the teardown counts its grace from the first.
const STRIPE_ONLY_SEQUENCES = new Set<LifecycleSequenceKey>([
    'trial_ending_3d',
    'trial_ending_2h',
    'subscription_ending_7d',
    'subscription_ending_3d',
    'subscription_ending_24h',
    'renewal_reminder_7d',
    'pause_resuming_3d',
    'more_time',
    'switch_to_yearly',
    'referral_invite',
])

// What makes each rung true, and what timestamp it is reacting to. Returning the timestamp rather
// than testing the window here keeps the delay and the expiry in one place for all of them.
function evaluate(key: LifecycleSequenceKey, snapshot: LifecycleSnapshot, now: Date): Rung | null {
    if (ACTIVATION_SEQUENCES.has(key) && alreadyReminded(snapshot)) return null
    if (snapshot.storeBilled && STRIPE_ONLY_SEQUENCES.has(key)) return null

    switch (key) {
        case 'subscription_ending_7d':
        case 'subscription_ending_3d':
        case 'subscription_ending_24h':
            return endingRung(snapshot, SUBSCRIPTION_ENDING_LEADS[key])
        case 'renewal_reminder_7d': {
            // A plan set to cancel no longer renews: the cancellation countdown speaks instead. Nor does
            // one paused since the request: the renewal is voided, its end has its own notice.
            if (!snapshot.renewalReminderAt || !snapshot.subscriptionPaid || snapshot.subscriptionCancelAt || (snapshot.pauseEndsAt && now < snapshot.pauseEndsAt)) return null
            return { agentId: null, agentName: null, at: snapshot.renewalReminderAt }
        }
        case 'trial_ending_3d':
            return trialEndingRung(snapshot, now, TRIAL_ENDING_LEAD_MS)
        case 'trial_ending_2h':
            // Only a trial without a card hears from it: two hours before the charge, a card has
            // nothing left to do (send.ts checks Stripe again).
            if (snapshot.stepsDone.has('payment_method')) return null
            return trialEndingRung(snapshot, now, TRIAL_FINAL_NOTICE_LEAD_MS)
        case 'trial_ended': {
            // `trialLapsed` rather than "not entitled": a declined first charge leaves the workspace
            // `past_due`, which is entitled, and it would otherwise never hear it is about to be
            // paused. The teardown counts its grace from this send.
            if (!snapshot.isFounder) return null
            if (!snapshot.trialEndsAt || snapshot.trialEndsAt > now || !snapshot.trialLapsed) return null
            return { agentId: null, agentName: null, at: snapshot.trialEndsAt }
        }
        case 'workspace_archive_expiring': {
            if (!snapshot.isFounder || !snapshot.boxesArchivedAt || !snapshot.pausedArchive) return null
            // Entitled with the machine still archived is a restore under way, not a pause.
            if (snapshot.subscriptionEntitled && !snapshot.trialLapsed) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.pausedArchive.expiresAt.getTime() - ARCHIVE_EXPIRING_LEAD_MS) }
        }
        case 'connect_ai': {
            if (!snapshot.isFounder || !snapshot.onboardingCompletedAt || !inTrial(snapshot, now)) return null
            const at = subjectEmailAt(snapshot, 'ai', new Date(snapshot.trialStartedAt.getTime() + CONNECT_AI_AFTER_MS))
            return at && { agentId: null, agentName: null, at }
        }
        case 'workspace_paused': {
            // Only a pause a declined payment caused: a trial that ended without a card heard it in
            // `trial_ended`, and a cancelled plan in the countdown before it.
            // `payment_failed_at` is never cleared once a payment goes through: the plan has to be
            // past due still for the decline to be the cause.
            if (!snapshot.isFounder || !snapshot.trialPaymentFailed || !snapshot.boxesArchivedAt || !snapshot.paymentFailedAt || snapshot.paymentFailedAt > snapshot.boxesArchivedAt) return null
            return { agentId: null, agentName: null, at: snapshot.boxesArchivedAt }
        }
        case 'pause_resuming_3d': {
            // A pause that ends in a cancellation never bills again: the countdown to its end speaks.
            if (!snapshot.isFounder || !snapshot.subscriptionPaid || snapshot.subscriptionCancelAt || !snapshot.pauseStartsAt || !snapshot.pauseEndsAt) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.pauseEndsAt.getTime() - PAUSE_RESUMING_LEAD_MS) }
        }
        case 'connect_tool':
        case 'team_invite':
        case 'automate_agent':
            return followUpRung(key, snapshot, now)
        case 'agent_idle':
            return pickAgent(snapshot.idleAgents, snapshot, key, now)
        // Both read the onboarding of the workspace the person is in, and only its founder owes it: a
        // member invited into a running workspace has nothing to resume. Two moments: a day after a
        // signup that stopped before the card screen (stopping there is `card_abandoned`'s), and three
        // hours into a trial whose onboarding is still unfinished, in place of `connect_ai`.
        case 'onboarding_resume': {
            if (!snapshot.isFounder || !snapshot.signedUpAt || snapshot.onboardingCompletedAt || snapshot.onboardingStep === 'trial') return null
            if (inTrial(snapshot, now)) return { agentId: null, agentName: null, at: new Date(snapshot.trialStartedAt.getTime() + CONNECT_AI_AFTER_MS), delayMs: 0 }
            return { agentId: null, agentName: null, at: snapshot.signedUpAt }
        }
        case 'card_abandoned_1h':
        case 'card_abandoned_24h': {
            // A trial refused at the card (a card that already had one) keeps its `trial_ends_at`: it
            // is past the card screen, with nothing left to start.
            if (!snapshot.isFounder || snapshot.onboardingStep !== 'trial' || !snapshot.cardScreenShownAt || snapshot.trialStartedAt || snapshot.trialEndsAt || snapshot.subscriptionEntitled) return null
            return { agentId: null, agentName: null, at: snapshot.cardScreenShownAt }
        }
        case 'organization_checkout_1h':
        case 'organization_checkout_24h': {
            const checkout = snapshot.organizationCheckout
            if (!checkout) return null
            const settled = checkout.organizationId === null ? snapshot.inOrganization : checkout.planStarted
            return settled ? null : { agentId: null, agentName: null, at: checkout.startedAt }
        }
        case 'more_time': {
            // WhatsApp or email, never both: the message carries the offer wherever it can, and the
            // email only steps in once the slot of that message has closed without it (someone who
            // replied during the trial, a send Bird refused, a workspace with no coworker to name).
            // The app shows the offer either way.
            if (!snapshot.isFounder || !inTrial(snapshot, now) || !snapshot.trialEndsAt) return null
            const facts = { trialing: true, startedAt: snapshot.trialStartedAt, endsAt: snapshot.trialEndsAt, cancelling: !!snapshot.subscriptionCancelAt, hasCard: snapshot.stepsDone.has('payment_method'), claimedAt: snapshot.moreTimeClaimedAt, coworkerLaunched: snapshot.stepsDone.has('first_agent'), activeDays: snapshot.activeDays }
            const tier = moreTimeTier(facts, now)
            if (!tier || Object.values(MORE_TIME_MESSAGES).some(key => snapshot.whatsappSent.has(key))) return null
            const opensAt = moreTimeOpensAt(snapshot.trialEndsAt)
            const awaitsWhatsApp = snapshot.whatsappReachable && isTemplateApproved(MORE_TIME_MESSAGES[tier])
            return { agentId: null, agentName: null, at: awaitsWhatsApp ? new Date(opensAt.getTime() + SLOT_WINDOW_MS) : opensAt }
        }
        case 'founder_note': {
            if (!snapshot.isFounder || !inTrial(snapshot, now)) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.trialStartedAt.getTime() + FOUNDER_NOTE_AFTER_MS) }
        }
        case 'switch_to_yearly': {
            if (!snapshot.isFounder || snapshot.planInterval !== 'monthly' || !snapshot.firstPaidAt || !isRenewingCustomer(snapshot, now)) return null
            if (activeDaysWithin(snapshot.activeDays, now, 30) < SWITCH_TO_YEARLY_ACTIVE_DAYS) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.firstPaidAt.getTime() + SWITCH_TO_YEARLY_AFTER_MS) }
        }
        case 'referral_invite': {
            // A lifetime deal has no invoice to take the referrer's months off.
            if (!snapshot.isFounder || (snapshot.planInterval !== 'monthly' && snapshot.planInterval !== 'yearly') || !snapshot.firstPaidAt || !isRenewingCustomer(snapshot, now)) return null
            if (activeDaysWithin(snapshot.activeDays, now, 30) < REFERRAL_INVITE_ACTIVE_DAYS) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.firstPaidAt.getTime() + REFERRAL_INVITE_AFTER_MS) }
        }
        case 'usage_review_3m':
        case 'usage_review_6m':
        case 'usage_review_9m':
        case 'usage_review_12m': {
            const since = customerSince(snapshot)
            if (!snapshot.isFounder || !since || !isRenewingCustomer(snapshot, now)) return null
            if (snapshot.planInterval === 'lifetime' && now.getTime() - since.getTime() < LIFETIME_QUIET_MS) return null
            return { agentId: null, agentName: null, at: addMonths(since, USAGE_REVIEW_MONTHS[key]) }
        }
        case 'usage_drop': {
            if (!snapshot.isFounder || (snapshot.planInterval !== 'monthly' && snapshot.planInterval !== 'yearly') || !snapshot.firstPaidAt || !isRenewingCustomer(snapshot, now)) return null
            if (now.getTime() - snapshot.firstPaidAt.getTime() < USAGE_DROP_PAYING_FOR_MS || !isUsageDropping(snapshot.activeDays, now)) return null
            // A state rather than a moment: due the moment it holds.
            return { agentId: null, agentName: null, at: now }
        }
        case 'agency_white_label': {
            if (!snapshot.agencySignal || !snapshot.isFounder || !snapshot.signedUpAt || snapshot.inOrganization) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.signedUpAt.getTime() + AGENCY_WHITE_LABEL_AFTER_MS) }
        }
        case 'agency_cancelled': {
            if (!snapshot.agencySignal || !snapshot.isFounder || !snapshot.cancelRequestedAt || !snapshot.subscriptionCancelAt || snapshot.inOrganization) return null
            return { agentId: null, agentName: null, at: new Date(snapshot.cancelRequestedAt.getTime() + AGENCY_CANCELLED_AFTER_MS) }
        }
        case 'trustpilot_invite': {
            const at = trustpilotAt(snapshot)
            // Not a filter on how they feel: a plan whose second payment has not gone through (over,
            // declined, or paused before it) has not reached the moment yet. A decline paid since
            // does not count: `payment_failed_at` stays after it.
            if (!snapshot.isFounder || !at || !snapshot.subscriptionPaid || !snapshot.subscriptionEntitled || snapshot.trialPaymentFailed) return null
            if (snapshot.pauseStartsAt && snapshot.pauseStartsAt <= at) return null
            // A power user only (send-customers.ts checks the routines and the broken coworkers).
            if (activeDaysWithin(snapshot.activeDays, now, TRUSTPILOT_ACTIVE_WINDOW_DAYS) < TRUSTPILOT_ACTIVE_DAYS) return null
            if (snapshot.paymentFailedAt && now.getTime() - snapshot.paymentFailedAt.getTime() < TRUSTPILOT_QUIET_MS) return null
            return { agentId: null, agentName: null, at }
        }
        case 'agent_recommendations': {
            if (!snapshot.isFounder || !snapshot.onboardingCompletedAt || snapshot.agentCount > 0 || snapshot.recommendationCount < 2) return null
            return { agentId: null, agentName: null, at: snapshot.onboardingCompletedAt }
        }
        case 'trial_started':
        case 'payment_failed':
            return null
    }
}

// The trial's email of its fourth day: the first of the three that applies, and only one of them
// per trial, whatever happens after. A work tool where the AI is in, else the team where nobody else
// is, else a task that runs on its own. Each waits on its WhatsApp message like `connect_ai`.
const FOLLOW_UP_GROUP = ['connect_tool', 'team_invite', 'automate_agent'] as const satisfies readonly LifecycleSequenceKey[]

function followUpOf(snapshot: LifecycleSnapshot): (typeof FOLLOW_UP_GROUP)[number] | null {
    const ai = snapshot.stepsDone.has('ai_provider')
    if (ai && !snapshot.stepsDone.has('work_tool')) return 'connect_tool'
    if (snapshot.memberCount === 1 && !snapshot.stepsDone.has('invite')) return 'team_invite'
    if (ai && !snapshot.stepsDone.has('schedule') && snapshot.firstAgent) return 'automate_agent'
    return null
}

function followUpRung(key: LifecycleSequenceKey, snapshot: LifecycleSnapshot, now: Date): Rung | null {
    if (!snapshot.isFounder || !inTrial(snapshot, now) || followUpOf(snapshot) !== key) return null
    const startedAt = snapshot.trialStartedAt
    if (snapshot.sent.some(sent => (FOLLOW_UP_GROUP as readonly string[]).includes(sent.sequenceKey) && sent.sentAt >= startedAt)) return null
    const due = new Date(startedAt.getTime() + FOLLOW_UP_AFTER_MS)
    if (key === 'automate_agent') return snapshot.firstAgent && { agentId: snapshot.firstAgent.id, agentName: snapshot.firstAgent.name, at: due }
    const at = subjectEmailAt(snapshot, key === 'connect_tool' ? 'tool' : 'team', due)
    return at && { agentId: null, agentName: null, at }
}

// Still inside the trial: once the date is past it is `trial_ended` that speaks, and it has a very
// different thing to say. A cancelled trial, scheduled or already ended, will never be charged:
// warning it that its plan is about to start is false, and `trial_ended` still tells it at the
// deadline that its workspace is being paused.
function trialEndingRung(snapshot: LifecycleSnapshot, now: Date, leadMs: number): Rung | null {
    if (!snapshot.isFounder || snapshot.subscriptionPaid) return null
    if (snapshot.subscriptionCancelAt || !snapshot.subscriptionEntitled) return null
    if (!snapshot.trialEndsAt || snapshot.trialEndsAt <= now) return null
    return { agentId: null, agentName: null, at: new Date(snapshot.trialEndsAt.getTime() - leadMs) }
}

// A trial that gets cancelled is `trial_ended`'s business, not this one's: both would otherwise
// fire fifteen minutes apart about the same event. The window check in `pickLifecycleEmail` handles
// a deadline still in the future on its own -- the age comes out negative and the rung is skipped.
function endingRung(snapshot: LifecycleSnapshot, leadMs: number): Rung | null {
    if (!snapshot.isFounder || !snapshot.subscriptionPaid || !snapshot.subscriptionCancelAt) return null
    return { agentId: null, agentName: null, at: new Date(snapshot.subscriptionCancelAt.getTime() - leadMs) }
}

function wantsCategory(snapshot: LifecycleSnapshot, category: EmailCategory): boolean {
    return category === 'billing' ? snapshot.wantsBilling : snapshot.wantsProduct
}

/**
 * The one email this recipient gets right now, or none. Walking the ladder top down and stopping at
 * the first rung that holds is what enforces "a single activation email at a time": the three
 * activation rungs sit next to each other and only the highest can come out.
 *
 * A rung that fails, for any reason including a muted category, hands over to the one below rather
 * than ending the pass, so someone who turned off product emails still hears that their trial ended.
 * The end-of-access rungs are `mandatory` and skip the category check altogether: they announce
 * that a workspace is about to be paused, which no email preference can be read as declining.
 */
export function pickLifecycleEmail(snapshot: LifecycleSnapshot, now: Date): LifecycleCandidate | null {
    for (const key of LIFECYCLE_LADDER) {
        const sequence = LIFECYCLE_SEQUENCES[key]
        if (!sequence.mandatory && !wantsCategory(snapshot, sequence.category)) continue

        if (sequence.category !== 'billing' && isInactive(snapshot.lastActiveAt, now)) continue

        const rung = evaluate(key, snapshot, now)
        if (!rung) continue
        if (alreadySent(snapshot, key, rung.agentId, now)) continue

        const age = now.getTime() - rung.at.getTime()
        if (age < (rung.delayMs ?? sequence.delayMs) || age > sequence.maxAgeMs) continue

        if (!sequence.urgent && isCapped(snapshot, now)) return null
        if (sequence.category !== 'billing' && isMarketingCapped(snapshot, now)) return null

        return {
            sequenceKey: key,
            userId: snapshot.userId,
            workspaceId: snapshot.workspaceId,
            agentId: rung.agentId,
            agentName: rung.agentName,
            category: sequence.category,
            urgent: sequence.urgent,
        }
    }

    return null
}

// Only what was sent to this person counts: a workspace-scoped email that went to a colleague blocks
// its own rung, but it does not use up this recipient's day. Nor does the receipt of a trial: it
// answers the click that started it, and the trial's own calendar opens three hours later.
function isCapped(snapshot: LifecycleSnapshot, now: Date): boolean {
    return snapshot.sent.some(sent => sent.recipientId === snapshot.userId && sent.sequenceKey !== 'trial_started' && now.getTime() - sent.sentAt.getTime() < LIFECYCLE_DAILY_CAP_MS)
}

function inTrial(snapshot: LifecycleSnapshot, now: Date): snapshot is LifecycleSnapshot & { trialStartedAt: Date } {
    return !!snapshot.trialStartedAt && snapshot.trialStartedAt <= now && !!snapshot.trialEndsAt && snapshot.trialEndsAt > now && !snapshot.subscriptionPaid
}

// Three marketing emails over the trial, or over any seven days outside it.
function isMarketingCapped(snapshot: LifecycleSnapshot, now: Date): boolean {
    const since = inTrial(snapshot, now) ? snapshot.trialStartedAt.getTime() : now.getTime() - MARKETING_WEEK_MS
    const cap = inTrial(snapshot, now) ? TRIAL_MARKETING_CAP : MARKETING_WEEKLY_CAP
    const marketing = snapshot.sent.filter(sent => sent.recipientId === snapshot.userId && LIFECYCLE_SEQUENCES[sent.sequenceKey]?.category !== 'billing' && sent.sentAt.getTime() >= since)
    return marketing.length >= cap
}
