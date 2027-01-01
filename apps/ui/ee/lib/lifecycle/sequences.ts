import type { EmailCategory } from '@/lib/notifications/prefs'

// The behaviour-triggered emails, and nothing else: every one of them reports a fact about this
// account. There is deliberately no feature announcement, no milestone and no generic "we miss you".
export const LIFECYCLE_SEQUENCE_KEYS = [
    'subscription_ending_24h',
    'subscription_ending_3d',
    'subscription_ending_7d',
    'renewal_reminder_7d',
    'trial_ended',
    'trial_ending_2h',
    'trial_ending_3d',
    'workspace_archive_expiring',
    'workspace_paused',
    'pause_resuming_3d',
    'connect_ai',
    'founder_note',
    'more_time',
    'connect_tool',
    'team_invite',
    'automate_agent',
    'agent_idle',
    'onboarding_resume',
    'card_abandoned_1h',
    'card_abandoned_24h',
    'organization_checkout_1h',
    'organization_checkout_24h',
    'agent_recommendations',
    'switch_to_yearly',
    'referral_invite',
    'usage_review_3m',
    'usage_review_6m',
    'usage_review_9m',
    'usage_review_12m',
    'usage_drop',
    'agency_white_label',
    'agency_cancelled',
    'trustpilot_invite',
    'trial_started',
    'payment_failed',
] as const

export type LifecycleSequenceKey = (typeof LIFECYCLE_SEQUENCE_KEYS)[number]

// What a second send would mean. Mirrored by the three partial unique indexes on
// `lifecycle_emails`: a sequence whose scope changes here has to change there too.
export type LifecycleScope = 'user' | 'workspace' | 'agent'

export type LifecycleSequence = {
    category: EmailCategory
    scope: LifecycleScope
    // Exempt from the one-a-day cap. Only for an email that stops being true tomorrow.
    urgent: boolean
    // Exempt from the category preference too. Only for the end-of-access notices: they announce
    // that a workspace is about to be paused or its archive deleted, which is not something a product
    // opt-out can be read as declining. A mandatory email travels without a List-Unsubscribe
    // header, because offering an opt-out we then ignore is worse than offering none.
    mandatory: boolean
    // How long the triggering fact has to settle before the email is worth sending.
    delayMs: number
    // Past this, sending would be re-engagement rather than a report, and the email is dropped.
    maxAgeMs: number
    // Lower goes first. The activation group (agent_idle, onboarding_resume, agent_recommendations)
    // shares its ranks so that exactly one of the three can ever come out of one pass.
    rank: number
}

const HOUR = 60 * 60_000
const DAY = 24 * HOUR

// The last notice before a trial ends. The teardown pauses an unpaid workspace the same two hours
// after `trial_ended`, so the notice and the grace mirror each other: two hours' warning either side.
export const TRIAL_FINAL_NOTICE_LEAD_MS = 2 * HOUR

// How long before the end of a pause chosen in the cancel flow its owner hears that it comes back.
export const PAUSE_RESUMING_LEAD_MS = 3 * DAY

// How long before a paused workspace's archive expires its owner hears about it. The purge waits
// this long after the send as well, so a notice that went out late still buys its full week.
export const ARCHIVE_EXPIRING_LEAD_MS = 7 * DAY

// The countdown rungs each react to `deadline - lead`, and their maxAge closes exactly where the
// next one opens: the seven-day reminder stops being sendable the moment the three-day one starts.
export const LIFECYCLE_SEQUENCES: Record<LifecycleSequenceKey, LifecycleSequence> = {
    subscription_ending_24h: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: DAY, rank: 0 },
    subscription_ending_3d: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: 2 * DAY, rank: 1 },
    subscription_ending_7d: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: 4 * DAY, rank: 2 },
    // Asked for from the cancel flow, by one person, for one renewal: user-scoped and kept out of the
    // once-only indexes, since the same person can ask again a month later. Mandatory because nobody
    // opts out of an email they requested a minute ago.
    renewal_reminder_7d: { category: 'billing', scope: 'user', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: 4 * DAY, rank: 2 },
    trial_ended: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: 2 * DAY, rank: 3 },
    // The two reminders before a trial's first charge go once per end date, kept out of the once-only
    // index: a trial pushed back is reminded again before its new end (decide.ts, alreadySent).
    trial_ending_2h: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: TRIAL_FINAL_NOTICE_LEAD_MS, rank: 4 },
    // Closes where the two-hour notice opens, so a trial never gets both in its last two hours.
    trial_ending_3d: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: DAY - TRIAL_FINAL_NOTICE_LEAD_MS, rank: 5 },
    // Open from a week before the archive expires up to the expiry itself. Workspace-scoped, but sent
    // once per archive rather than once for life: a workspace paused, restored and paused again is
    // owed a second notice. Kept out of `lifecycle_emails_once_per_workspace_idx` for that reason.
    workspace_archive_expiring: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: ARCHIVE_EXPIRING_LEAD_MS, rank: 6 },
    // The pause that follows a declined payment, once per archive like the notice above: a workspace
    // paused, brought back and paused again hears about each pause. Mandatory: it says the coworkers
    // stopped and how to bring them back.
    workspace_paused: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: 2 * DAY, rank: 6 },
    // Three days before the end of the pause a paying customer chose in the cancel flow: the workspace
    // comes back and is billed again. Once per pause, like the notice above, so kept out of the
    // once-only index. Not mandatory: it reports a date the customer picked, nothing is lost.
    pause_resuming_3d: { category: 'billing', scope: 'workspace', urgent: true, mandatory: false, delayMs: 0, maxAgeMs: PAUSE_RESUMING_LEAD_MS, rank: 6 },
    // The trial's calendar (trial-calendar.ts) decides when: 3 hours into a trial without an AI, or a
    // day after the WhatsApp message on the same subject. Once per workspace.
    connect_ai: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: DAY, rank: 7 },
    // A day into the trial, from a co-founder. Once per workspace.
    founder_note: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: DAY, rank: 7 },
    // The last day of a trial its owner kept coming back to (ee/lib/billing/more-time.ts), when the
    // WhatsApp message cannot carry the offer. Once per workspace. Urgent: the offer ends with the
    // trial, and the day-before reminder opens at the same moment and would otherwise take the day.
    // It still counts among the trial's marketing emails.
    more_time: { category: 'product', scope: 'workspace', urgent: true, mandatory: false, delayMs: 0, maxAgeMs: DAY, rank: 7 },
    // The trial's fourth day: one of the three, the first that applies (decide.ts, followUpOf).
    connect_tool: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 2 * DAY, rank: 8 },
    team_invite: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 2 * DAY, rank: 8 },
    automate_agent: { category: 'product', scope: 'agent', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 2 * DAY, rank: 8 },
    agent_idle: { category: 'product', scope: 'agent', urgent: false, mandatory: false, delayMs: DAY, maxAgeMs: 2 * DAY, rank: 9 },
    // Stopped on the card screen of the trial without starting it: a reminder an hour later, then the
    // link to a trial without a card a day later. Each once per workspace; the first closes where the
    // second opens, so a reminder that missed its day never goes out beside the link.
    card_abandoned_1h: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: HOUR, maxAgeMs: DAY, rank: 10 },
    card_abandoned_24h: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: DAY, maxAgeMs: 2 * DAY, rank: 10 },
    // Left the payment of an organization's plan unpaid (organization_checkout_starts): the way back to
    // the console an hour later, then a day later. Each once per person, closing where the next opens like
    // the two above. Ahead of `onboarding_resume`, due the same day for an account born on the form.
    organization_checkout_1h: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: HOUR, maxAgeMs: DAY, rank: 9 },
    organization_checkout_24h: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: DAY, maxAgeMs: 2 * DAY, rank: 9 },
    onboarding_resume: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: DAY, maxAgeMs: 2 * DAY, rank: 10 },
    agent_recommendations: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: DAY, maxAgeMs: 2 * DAY, rank: 11 },
    // A monthly subscriber who uses it a lot, between day 35 and day 45 of paying: the yearly price.
    // Once per person, for life.
    switch_to_yearly: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 10 * DAY, rank: 12 },
    // Three weeks into paying, to a subscriber who comes back: their referral link. Once per person.
    referral_invite: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 12 },
    // What the coworkers did, every three months of a plan (USAGE_REVIEW_MONTHS). Each once per workspace.
    usage_review_3m: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 13 },
    usage_review_6m: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 13 },
    usage_review_9m: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 13 },
    usage_review_12m: { category: 'product', scope: 'workspace', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 13 },
    // A subscriber who comes back much less than before (activity.ts, isUsageDropping): what the
    // coworkers did, and an idea. Not once for life: at most one every USAGE_DROP_EVERY_MS, per person.
    usage_drop: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: DAY, rank: 14 },
    // An account that builds for clients (decide.ts, agencySignal): the white label a week after it
    // signed up, with its video, and one email three days after asking if it cancels. Each once per
    // person.
    agency_white_label: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 3 * DAY, rank: 15 },
    agency_cancelled: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 3 * DAY, rank: 15 },
    // A review on Trustpilot, asked of a power user only (TRUSTPILOT_ACTIVE_DAYS below, and nothing
    // gone wrong for a week). Once per person, for life.
    trustpilot_invite: { category: 'product', scope: 'user', urgent: false, mandatory: false, delayMs: 0, maxAgeMs: 7 * DAY, rank: 16 },
    // Fired inline when the trial starts, never by the sweeper: it is a receipt, and a receipt that
    // arrives fifteen minutes late is a worse receipt.
    trial_started: { category: 'billing', scope: 'workspace', urgent: true, mandatory: false, delayMs: 0, maxAgeMs: DAY, rank: 99 },
    // Fired inline from the Stripe webhook when a renewal is declined: the workspace is paused on the
    // next teardown sweep. In no unique index, since a workspace can miss more than one renewal.
    payment_failed: { category: 'billing', scope: 'workspace', urgent: true, mandatory: true, delayMs: 0, maxAgeMs: DAY, rank: 99 },
}

// How far ahead of the deadline each countdown rung fires. Read by `decide.ts` and by the copy, so
// the number in the subject line and the number in the ladder cannot drift apart.
export const SUBSCRIPTION_ENDING_LEADS: Record<'subscription_ending_7d' | 'subscription_ending_3d' | 'subscription_ending_24h', number> = {
    subscription_ending_7d: 7 * DAY,
    subscription_ending_3d: 3 * DAY,
    subscription_ending_24h: DAY,
}

// How long before a renewal the reminder asked for from the cancel flow goes out: early enough to
// cancel calmly before the card is charged.
export const RENEWAL_REMINDER_LEAD_MS = 7 * DAY

// A day ahead of the end of the trial. The key still says 3d because it is what `lifecycle_emails`
// stores, and the trials sent their reminder under it: renaming it would send it a second time.
export const TRIAL_ENDING_LEAD_MS = DAY

// Switched off on 24/09/2026 for every account, paid ones included. The Foreman onboarding leaves
// nearly every trial with a running agent, and a trial of a few days has room for one reminder, not a
// drip. Their rungs, templates and tests stay so that switching one back on is a one-line change.
// The activation group joined them on 01/10/2026, with every agent notification email.
// onboarding_resume, team_invite and automate_agent came back on 14/12/2026 with the trial's
// calendar (RER-1079), on new triggers.
export const PAUSED_LIFECYCLE_SEQUENCES: ReadonlySet<LifecycleSequenceKey> = new Set(['agent_idle', 'agent_recommendations'])

// The activation group: at most one of them per person, ever, the day after they arrive.
export const ACTIVATION_SEQUENCES: ReadonlySet<LifecycleSequenceKey> = new Set(['agent_idle', 'onboarding_resume', 'agent_recommendations'])

// Sent inline by their own caller, never by the sweeper: no discovery query and no rung.
const INLINE_LIFECYCLE_SEQUENCES: ReadonlySet<LifecycleSequenceKey> = new Set(['trial_started', 'payment_failed'])

// The order the sweeper walks.
export const LIFECYCLE_LADDER: LifecycleSequenceKey[] = LIFECYCLE_SEQUENCE_KEYS.filter(key => !INLINE_LIFECYCLE_SEQUENCES.has(key) && !PAUSED_LIFECYCLE_SEQUENCES.has(key)).sort((a, b) => LIFECYCLE_SEQUENCES[a].rank - LIFECYCLE_SEQUENCES[b].rank)

// How long into a trial the email that asks for an AI waits: the first coworker has had time to run.
// An onboarding still unfinished by then hears about that instead.
export const CONNECT_AI_AFTER_MS = 3 * HOUR

export const FOUNDER_NOTE_AFTER_MS = DAY

// The fourth day of the trial: a work tool, the team, or a task that runs on its own.
export const FOLLOW_UP_AFTER_MS = 3 * DAY

// From the first payment of a monthly plan: the yearly price is offered from day 35 (see its maxAge).
export const SWITCH_TO_YEARLY_AFTER_MS = 35 * DAY
// What counts as using it a lot: active this many days of the last 30.
export const SWITCH_TO_YEARLY_ACTIVE_DAYS = 15

export const REFERRAL_INVITE_AFTER_MS = 21 * DAY
export const REFERRAL_INVITE_ACTIVE_DAYS = 10

// The review goes out this many months after the first payment of a plan, or after a lifetime deal
// was redeemed.
export const USAGE_REVIEW_MONTHS = { usage_review_3m: 3, usage_review_6m: 6, usage_review_9m: 9, usage_review_12m: 12 } as const satisfies Partial<Record<LifecycleSequenceKey, number>>
export type UsageReviewKey = keyof typeof USAGE_REVIEW_MONTHS

// A lifetime deal can still be refunded on AppSumo before this: nothing is sent to it earlier.
export const LIFETIME_QUIET_MS = 60 * DAY

// Paying for at least this long before a drop is read: the first weeks have no habit to drop from.
export const USAGE_DROP_PAYING_FOR_MS = 30 * DAY
export const USAGE_DROP_EVERY_MS = 30 * DAY

export const AGENCY_WHITE_LABEL_AFTER_MS = 7 * DAY
export const AGENCY_CANCELLED_AFTER_MS = 3 * DAY

// When the review is asked for: three days after the second payment of a monthly plan, a month into
// a yearly one, 45 days into a lifetime deal.
export const TRUSTPILOT_AFTER_SECOND_PAYMENT_MS = 3 * DAY
export const TRUSTPILOT_YEARLY_AFTER_MS = 30 * DAY
export const TRUSTPILOT_LIFETIME_AFTER_MS = 45 * DAY
// Only a power user is asked for a review: back on 8 days of the last 14, nothing gone wrong for a
// week (no declined payment, no broken coworker), and a routine that worked in those 14 days.
export const TRUSTPILOT_ACTIVE_DAYS = 8
export const TRUSTPILOT_ACTIVE_WINDOW_DAYS = 14
export const TRUSTPILOT_QUIET_MS = 7 * DAY

// One non-urgent email a day per recipient, whatever the sequence.
export const LIFECYCLE_DAILY_CAP_MS = DAY

// The marketing emails (every sequence that is not billing) one person gets: three over any seven
// days, and three over a whole trial, which its own calendar spaces out. What was sent before the
// trial started does not count against it.
export const MARKETING_WEEKLY_CAP = 3
export const MARKETING_WEEK_MS = 7 * DAY
export const TRIAL_MARKETING_CAP = 3

// Nothing older than this is ever a candidate, so the first tick after a deploy cannot mail the
// entire back catalogue of accounts. Read once here rather than at every call site.
export function lifecycleFloor(): Date | null {
    const raw = process.env.LIFECYCLE_EMAILS_START_AT
    if (!raw) return null
    const parsed = new Date(raw)
    return Number.isNaN(parsed.getTime()) ? null : parsed
}
