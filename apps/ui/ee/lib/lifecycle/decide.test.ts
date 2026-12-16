import { describe, expect, it, vi } from 'vitest'
import { isTemplateApproved } from '@/lib/whatsapp/templates'
import type * as Templates from '@/lib/whatsapp/templates'
import { pickLifecycleEmail, type LifecycleSnapshot } from './decide'
import type * as Sequences from './sequences'

// No template is approved unless a case says so: what Bird has approved must not move these cases.
vi.mock('@/lib/whatsapp/templates', async importOriginal => ({ ...(await importOriginal<typeof Templates>()), isTemplateApproved: vi.fn(() => false) }))

// The activation group is paused, not removed: these cases keep pinning how it behaves once it is
// switched back on.
vi.mock('./sequences', async importOriginal => {
    const actual = await importOriginal<typeof Sequences>()
    const LIFECYCLE_LADDER = actual.LIFECYCLE_SEQUENCE_KEYS.filter(key => key !== 'trial_started' && (!actual.PAUSED_LIFECYCLE_SEQUENCES.has(key) || actual.ACTIVATION_SEQUENCES.has(key))).sort(
        (a, b) => actual.LIFECYCLE_SEQUENCES[a].rank - actual.LIFECYCLE_SEQUENCES[b].rank,
    )
    return { ...actual, LIFECYCLE_LADDER }
})

const NOW = new Date('2026-09-03T12:00:00.000Z')
const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function ago(ms: number): Date {
    return new Date(NOW.getTime() - ms)
}

function ahead(ms: number): Date {
    return new Date(NOW.getTime() + ms)
}

function snapshot(overrides: Partial<LifecycleSnapshot> = {}): LifecycleSnapshot {
    return {
        userId: 'user-1',
        workspaceId: 1,
        isFounder: true,
        signedUpAt: ago(30 * HOUR),
        lastActiveAt: ago(HOUR),
        trialStartedAt: null,
        onboardingStep: null,
        onboardingCompletedAt: ago(30 * HOUR),
        trialEndsAt: ahead(5 * DAY),
        subscriptionEntitled: true,
        trialLapsed: false,
        trialPaymentFailed: false,
        subscriptionPaid: false,
        firstPaidAt: null,
        planInterval: null,
        lifetimeSince: null,
        agencySignal: false,
        inOrganization: false,
        cancelRequestedAt: null,
        subscriptionCancelAt: null,
        boxesArchivedAt: null,
        paymentFailedAt: null,
        pausedArchive: null,
        pauseStartsAt: null,
        pauseEndsAt: null,
        renewalReminderAt: null,
        memberCount: 2,
        agentCount: 1,
        successfulRuns: 0,
        idleAgents: [],
        firstAgent: null,
        activeDays: new Set(),
        moreTimeClaimedAt: null,
        cardScreenShownAt: null,
        recommendationCount: 0,
        sent: [],
        stepsDone: new Set(),
        whatsappReachable: false,
        whatsappSent: new Map(),
        wantsProduct: true,
        wantsBilling: true,
        ...overrides,
    }
}

function sent(sequenceKey: LifecycleSnapshot['sent'][number]['sequenceKey'], overrides: Partial<LifecycleSnapshot['sent'][number]> = {}) {
    return { sequenceKey, agentId: null, sentAt: ago(30 * DAY), recipientId: 'user-1', ...overrides }
}

describe('pickLifecycleEmail', () => {
    it('picks the activation email highest on the ladder', () => {
        const activation = snapshot({
            onboardingCompletedAt: null,
            agentCount: 0,
            recommendationCount: 3,
            idleAgents: [{ id: 'agent-1', name: 'Atlas', at: ago(DAY + HOUR) }],
        })

        expect(pickLifecycleEmail(activation, NOW)?.sequenceKey).toBe('agent_idle')
        expect(pickLifecycleEmail({ ...activation, idleAgents: [] }, NOW)?.sequenceKey).toBe('onboarding_resume')
        expect(pickLifecycleEmail({ ...activation, idleAgents: [], onboardingCompletedAt: ago(30 * HOUR) }, NOW)?.sequenceKey).toBe('agent_recommendations')
    })

    it('leaves the onboarding emails to the founder of the workspace', () => {
        const member = snapshot({ isFounder: false, onboardingCompletedAt: null, agentCount: 0, recommendationCount: 3 })
        expect(pickLifecycleEmail(member, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...member, onboardingCompletedAt: ago(30 * HOUR) }, NOW)).toBeNull()
    })

    it('sends nothing rather than a thin recommendation list', () => {
        const thin = snapshot({ agentCount: 0, recommendationCount: 1 })
        expect(pickLifecycleEmail(thin, NOW)).toBeNull()
    })

    it('caps non-urgent emails at one a day', () => {
        const eligible = snapshot({ onboardingCompletedAt: null, sent: [sent('team_invite', { sentAt: ago(DAY - HOUR) })] })
        expect(pickLifecycleEmail(eligible, NOW)).toBeNull()

        const yesterday = { ...eligible, sent: [sent('team_invite', { sentAt: ago(DAY + HOUR) })] }
        expect(pickLifecycleEmail(yesterday, NOW)?.sequenceKey).toBe('onboarding_resume')
    })

    it('lets a colleague keep their own day', () => {
        const colleagueGotIt = snapshot({
            onboardingCompletedAt: null,
            sent: [sent('trial_ending_3d', { sentAt: ago(HOUR), recipientId: 'user-2' })],
        })
        expect(pickLifecycleEmail(colleagueGotIt, NOW)?.sequenceKey).toBe('onboarding_resume')
    })

    it('lets the end of a trial through the cap and past an eligible activation email', () => {
        const trialOver = snapshot({
            trialEndsAt: ago(HOUR),
            subscriptionEntitled: false,
            trialLapsed: true,
            onboardingCompletedAt: null,
            idleAgents: [{ id: 'agent-1', name: 'Atlas', at: ago(4 * HOUR) }],
            sent: [sent('agent_idle', { sentAt: ago(HOUR), agentId: 'agent-9' })],
        })
        expect(pickLifecycleEmail(trialOver, NOW)?.sequenceKey).toBe('trial_ended')
    })

    // A muted rung hands over to the one below rather than ending the pass. Muting billing is the
    // asymmetric case: every billing rung left in the ladder is an end-of-access notice, and those
    // ignore the preference entirely (see 'the end-of-access rungs' below).
    it('hands over to the rung below a muted category', () => {
        const both = snapshot({
            trialEndsAt: ago(HOUR),
            subscriptionEntitled: false,
            trialLapsed: true,
            onboardingCompletedAt: null,
            idleAgents: [{ id: 'agent-1', name: 'Atlas', at: ago(DAY + HOUR) }],
        })

        expect(pickLifecycleEmail({ ...both, wantsProduct: false }, NOW)?.sequenceKey).toBe('trial_ended')
        expect(pickLifecycleEmail({ ...both, sent: [sent('trial_ended')], wantsProduct: false }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...both, sent: [sent('trial_ended')] }, NOW)?.sequenceKey).toBe('agent_idle')
    })

    it('sends one activation reminder per person, ever', () => {
        const twoIdle = snapshot({
            agentCount: 0,
            recommendationCount: 3,
            idleAgents: [
                { id: 'agent-1', name: 'Atlas', at: ago(DAY + 2 * HOUR) },
                { id: 'agent-2', name: 'Vega', at: ago(DAY + HOUR) },
            ],
        })
        expect(pickLifecycleEmail({ ...twoIdle, sent: [sent('agent_idle', { agentId: 'agent-1' })] }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...twoIdle, idleAgents: [], sent: [sent('onboarding_resume')] }, NOW)).toBeNull()

        const colleagueReminded = pickLifecycleEmail({ ...twoIdle, sent: [sent('agent_idle', { agentId: 'agent-1', recipientId: 'user-2' })] }, NOW)
        expect(colleagueReminded?.agentId).toBe('agent-2')
    })

    it('never repeats a workspace-scoped email', () => {
        const reminded = snapshot({ trialEndsAt: ahead(12 * HOUR), sent: [sent('trial_ending_3d', { sentAt: ago(HOUR) })] })
        expect(pickLifecycleEmail(reminded, NOW)).toBeNull()
    })

    it('reminds a trial again before the new end it was pushed back to', () => {
        // Reminded the day before its first end, then given three more days on that last day.
        const pushedBack = snapshot({ trialEndsAt: ahead(20 * HOUR), sent: [sent('trial_ending_3d', { sentAt: ago(3 * DAY) })] })
        expect(pickLifecycleEmail(pushedBack, NOW)?.sequenceKey).toBe('trial_ending_3d')
    })

    it('never sends a paused sequence', () => {
        const trialLongOver = snapshot({ trialEndsAt: ago(4 * DAY), subscriptionEntitled: true })
        expect(pickLifecycleEmail(trialLongOver, NOW)).toBeNull()
    })

    it('holds an activation email until the fact has settled, and drops it once stale', () => {
        const tooFresh = snapshot({ onboardingCompletedAt: null, signedUpAt: ago(20 * HOUR) })
        expect(pickLifecycleEmail(tooFresh, NOW)).toBeNull()

        const stale = snapshot({ onboardingCompletedAt: null, signedUpAt: ago(3 * DAY) })
        expect(pickLifecycleEmail(stale, NOW)).toBeNull()
    })

    it('picks the same agent on a retry when two were created together', () => {
        const twins = snapshot({
            idleAgents: [
                { id: 'agent-b', name: 'Vega', at: ago(DAY + HOUR) },
                { id: 'agent-a', name: 'Atlas', at: ago(DAY + HOUR) },
            ],
        })
        expect(pickLifecycleEmail(twins, NOW)?.agentId).toBe('agent-a')
    })
})

describe('the end-of-access rungs', () => {
    const paying = { subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(90 * DAY) }

    it('walks the countdown one rung at a time', () => {
        const endsIn = (ms: number) => snapshot({ ...paying, subscriptionCancelAt: ahead(ms) })

        expect(pickLifecycleEmail(endsIn(8 * DAY), NOW)).toBeNull()
        expect(pickLifecycleEmail(endsIn(5 * DAY), NOW)?.sequenceKey).toBe('subscription_ending_7d')
        expect(pickLifecycleEmail(endsIn(2 * DAY), NOW)?.sequenceKey).toBe('subscription_ending_3d')
        expect(pickLifecycleEmail(endsIn(12 * HOUR), NOW)?.sequenceKey).toBe('subscription_ending_24h')
    })

    // A cancellation scheduled at the last minute must not replay the whole ladder: the two wider
    // rungs have already gone stale by the time their deadline arrives.
    it('sends only the last reminder when the cancellation lands late', () => {
        const late = snapshot({ ...paying, subscriptionCancelAt: ahead(6 * HOUR) })
        expect(pickLifecycleEmail(late, NOW)?.sequenceKey).toBe('subscription_ending_24h')
        expect(pickLifecycleEmail({ ...late, sent: [sent('subscription_ending_24h')] }, NOW)).toBeNull()
    })

    it('says nothing when the subscription renews', () => {
        expect(pickLifecycleEmail(snapshot({ ...paying, subscriptionCancelAt: null }), NOW)).toBeNull()
    })

    // A cancelled trial is never charged: telling it its plan starts in two hours is false, and the
    // subscription countdown is for paid plans only. It hears once, when the trial is over.
    it('says nothing to a cancelled trial until it ends', () => {
        const cancelled = (endsIn: number) => snapshot({ subscriptionPaid: false, subscriptionCancelAt: ahead(endsIn), trialEndsAt: ahead(endsIn) })
        expect(pickLifecycleEmail(cancelled(12 * HOUR), NOW)).toBeNull()
        expect(pickLifecycleEmail(cancelled(HOUR), NOW)).toBeNull()

        const endedOnTheSpot = snapshot({ subscriptionEntitled: false, trialLapsed: true, trialEndsAt: ahead(12 * HOUR) })
        expect(pickLifecycleEmail(endedOnTheSpot, NOW)).toBeNull()

        const over = snapshot({ subscriptionEntitled: false, trialLapsed: true, subscriptionCancelAt: ago(HOUR), trialEndsAt: ago(HOUR) })
        expect(pickLifecycleEmail(over, NOW)?.sequenceKey).toBe('trial_ended')
    })

    it('warns again once the cancellation is withdrawn', () => {
        const resumed = snapshot({ subscriptionCancelAt: null, trialEndsAt: ahead(12 * HOUR) })
        expect(pickLifecycleEmail(resumed, NOW)?.sequenceKey).toBe('trial_ending_3d')
    })

    // Workspace 11306 in production: trial started 2026-10-05 19:09:55 UTC and cancelled 72 seconds
    // later, so Stripe set `cancel_at` to the trial end. It still got both reminders, the second one
    // telling it the card on file was about to be charged.
    describe('a trial cancelled 72 seconds after it started (workspace 11306)', () => {
        const trialEndsAt = new Date('2026-10-08T19:09:55.000Z')
        const cancelledTrial = (sentSoFar: LifecycleSnapshot['sent'] = []) =>
            snapshot({ workspaceId: 11306, subscriptionEntitled: true, subscriptionPaid: false, trialLapsed: false, trialEndsAt, subscriptionCancelAt: trialEndsAt, sent: sentSoFar })

        it('sends no « trial ends tomorrow » at the 2026-10-07 19:15 tick', () => {
            expect(pickLifecycleEmail(cancelledTrial(), new Date('2026-10-07T19:15:32.000Z'))).toBeNull()
        })

        it('sends no « your plan starts in 2 hours » at the 2026-10-08 17:15 tick', () => {
            expect(pickLifecycleEmail(cancelledTrial(), new Date('2026-10-08T17:15:38.000Z'))).toBeNull()
        })
    })

    it('warns a day before the trial ends, then two hours before, then hands over', () => {
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(2 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(12 * HOUR) }), NOW)?.sequenceKey).toBe('trial_ending_3d')
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(3 * HOUR) }), NOW)?.sequenceKey).toBe('trial_ending_3d')
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(90 * 60_000) }), NOW)?.sequenceKey).toBe('trial_ending_2h')

        const over = snapshot({ trialEndsAt: ago(2 * HOUR), subscriptionEntitled: false, trialLapsed: true })
        expect(pickLifecycleEmail(over, NOW)?.sequenceKey).toBe('trial_ended')
    })

    // A reminder missed in its window is not replayed on top of the two-hour notice.
    it('sends only the two-hour notice in the last two hours', () => {
        const lastHours = snapshot({ trialEndsAt: ahead(HOUR) })
        expect(pickLifecycleEmail(lastHours, NOW)?.sequenceKey).toBe('trial_ending_2h')
        expect(pickLifecycleEmail({ ...lastHours, sent: [sent('trial_ending_2h', { sentAt: ago(30 * 60_000) })] }, NOW)).toBeNull()
    })

    it('says nothing two hours out to a trial already converted', () => {
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(HOUR), subscriptionPaid: true }), NOW)).toBeNull()
    })

    it('says nothing two hours out to a trial with a card', () => {
        expect(pickLifecycleEmail(snapshot({ trialEndsAt: ahead(HOUR), stepsDone: new Set(['payment_method']) }), NOW)).toBeNull()
    })

    // Right after the deadline a card-backed trial reads `active` with nothing paid while Stripe
    // prepares the first charge. It has not lapsed, and must not be told its workspace is going.
    it('waits for the first charge before calling a trial over', () => {
        const charging = snapshot({ trialEndsAt: ago(HOUR), subscriptionEntitled: true, subscriptionPaid: true })
        expect(pickLifecycleEmail(charging, NOW)).toBeNull()

        const declined = snapshot({ trialEndsAt: ago(2 * HOUR), subscriptionEntitled: true, subscriptionPaid: true, trialLapsed: true, trialPaymentFailed: true })
        expect(pickLifecycleEmail(declined, NOW)?.sequenceKey).toBe('trial_ended')
    })

    // They announce that a machine is about to be switched off. No email preference reads as
    // declining that, and the daily cap does not get to hold one back either.
    it('ignores the category opt-out and the daily cap', () => {
        const muted = snapshot({
            ...paying,
            subscriptionCancelAt: ahead(12 * HOUR),
            wantsBilling: false,
            wantsProduct: false,
            sent: [sent('agent_idle', { sentAt: ago(HOUR) })],
        })
        expect(pickLifecycleEmail(muted, NOW)?.sequenceKey).toBe('subscription_ending_24h')
    })

    it('only ever talks to the founder', () => {
        const member = snapshot({ ...paying, subscriptionCancelAt: ahead(12 * HOUR), isFounder: false })
        expect(pickLifecycleEmail(member, NOW)).toBeNull()
    })
})

describe('the archive expiry notice', () => {
    const archivedAt = ago(85 * DAY)

    // Paused after its trial lapsed, its archive expiring in five days.
    function paused(overrides: Partial<LifecycleSnapshot> = {}): LifecycleSnapshot {
        return snapshot({
            trialEndsAt: ago(86 * DAY),
            subscriptionEntitled: false,
            trialLapsed: true,
            boxesArchivedAt: archivedAt,
            pausedArchive: { archivedAt, expiresAt: ahead(5 * DAY) },
            ...overrides,
        })
    }

    it('warns the founder in the week before the archive expires', () => {
        expect(pickLifecycleEmail(paused(), NOW)?.sequenceKey).toBe('workspace_archive_expiring')
        expect(pickLifecycleEmail(paused({ isFounder: false }), NOW)).toBeNull()
    })

    it('opens a week out and closes at the expiry', () => {
        const expiringIn = (ms: number) => paused({ pausedArchive: { archivedAt, expiresAt: ahead(ms) } })

        expect(pickLifecycleEmail(expiringIn(7 * DAY + HOUR), NOW)).toBeNull()
        expect(pickLifecycleEmail(expiringIn(7 * DAY), NOW)?.sequenceKey).toBe('workspace_archive_expiring')
        expect(pickLifecycleEmail(expiringIn(HOUR), NOW)?.sequenceKey).toBe('workspace_archive_expiring')
        expect(pickLifecycleEmail(expiringIn(-HOUR), NOW)).toBeNull()
    })

    it('says nothing to a workspace that is not paused', () => {
        expect(pickLifecycleEmail(paused({ boxesArchivedAt: null }), NOW)).toBeNull()
        expect(pickLifecycleEmail(paused({ pausedArchive: null }), NOW)).toBeNull()
    })

    // Entitled with the machine still archived is a restore under way.
    it('says nothing once access is back', () => {
        expect(pickLifecycleEmail(paused({ subscriptionEntitled: true, trialLapsed: false }), NOW)).toBeNull()
    })

    // A never-paid trial whose first charge was declined reads `past_due`, which is entitled.
    it('treats a lapsed trial still on past_due as paused', () => {
        expect(pickLifecycleEmail(paused({ subscriptionEntitled: true, trialLapsed: true }), NOW)?.sequenceKey).toBe('workspace_archive_expiring')
    })

    it('is sent once per archive, not once per workspace', () => {
        expect(pickLifecycleEmail(paused({ sent: [sent('workspace_archive_expiring', { sentAt: ago(DAY) })] }), NOW)).toBeNull()
        expect(pickLifecycleEmail(paused({ sent: [sent('workspace_archive_expiring', { sentAt: archivedAt })] }), NOW)).toBeNull()

        // Sent about an earlier pause, before this archive was taken.
        const earlier = sent('workspace_archive_expiring', { sentAt: new Date(archivedAt.getTime() - DAY) })
        expect(pickLifecycleEmail(paused({ sent: [earlier] }), NOW)?.sequenceKey).toBe('workspace_archive_expiring')
    })

    it('ignores the category opt-out and the daily cap', () => {
        const muted = paused({ wantsBilling: false, wantsProduct: false, sent: [sent('agent_idle', { sentAt: ago(HOUR) })] })
        expect(pickLifecycleEmail(muted, NOW)?.sequenceKey).toBe('workspace_archive_expiring')
    })
})

describe('the renewal reminder', () => {
    const paying = { subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(90 * DAY) }

    it('goes out once its date has come, and not before', () => {
        expect(pickLifecycleEmail(snapshot({ ...paying, renewalReminderAt: ahead(HOUR) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(snapshot({ ...paying, renewalReminderAt: ago(HOUR) }), NOW)?.sequenceKey).toBe('renewal_reminder_7d')
        expect(pickLifecycleEmail(snapshot({ ...paying, renewalReminderAt: ago(5 * DAY) }), NOW)).toBeNull()
    })

    // Asked for, so sent to whoever asked: the founder rule of the other billing emails does not apply.
    it('reaches the person who asked even when they are not the founder', () => {
        expect(pickLifecycleEmail(snapshot({ ...paying, isFounder: false, renewalReminderAt: ago(HOUR) }), NOW)?.sequenceKey).toBe('renewal_reminder_7d')
    })

    it('says nothing about a renewal that will not happen', () => {
        expect(pickLifecycleEmail(snapshot({ ...paying, renewalReminderAt: ago(HOUR), subscriptionCancelAt: ahead(10 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(snapshot({ subscriptionPaid: false, renewalReminderAt: ago(HOUR), trialEndsAt: ahead(10 * DAY) }), NOW)).toBeNull()
    })

    it('sends once per request, and again for a later one', () => {
        const due = snapshot({ ...paying, renewalReminderAt: ago(HOUR), sent: [sent('renewal_reminder_7d', { sentAt: ago(30 * 60_000) })] })
        expect(pickLifecycleEmail(due, NOW)).toBeNull()

        const nextMonth = snapshot({ ...paying, renewalReminderAt: ago(HOUR), sent: [sent('renewal_reminder_7d', { sentAt: ago(30 * DAY) })] })
        expect(pickLifecycleEmail(nextMonth, NOW)?.sequenceKey).toBe('renewal_reminder_7d')
    })

    it('is not used up by a reminder a colleague asked for', () => {
        const colleague = snapshot({ ...paying, renewalReminderAt: ago(HOUR), sent: [sent('renewal_reminder_7d', { sentAt: ago(30 * 60_000), recipientId: 'user-2' })] })
        expect(pickLifecycleEmail(colleague, NOW)?.sequenceKey).toBe('renewal_reminder_7d')
    })
})

describe('the paused activation group', () => {
    it('stays off the ladder the sweeper walks, but for the onboarding reminder the trial calendar brought back', async () => {
        const { ACTIVATION_SEQUENCES, LIFECYCLE_LADDER } = await vi.importActual<typeof Sequences>('./sequences')

        expect(LIFECYCLE_LADDER.filter(key => ACTIVATION_SEQUENCES.has(key))).toEqual(['onboarding_resume'])
    })
})

describe('the marketing rules', () => {
    // The onboarding reminder is the simplest marketing rung: a founder who signed up and stopped.
    const stopped = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ onboardingCompletedAt: null, agentCount: 0, ...overrides })

    it('writes no marketing to someone inactive for 30 days, but still the billing', () => {
        expect(pickLifecycleEmail(stopped({ lastActiveAt: ago(31 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(stopped({ lastActiveAt: ago(29 * DAY) }), NOW)?.sequenceKey).toBe('onboarding_resume')

        const endingTomorrow = snapshot({ lastActiveAt: ago(40 * DAY), trialEndsAt: ahead(20 * HOUR) })
        expect(pickLifecycleEmail(endingTomorrow, NOW)?.sequenceKey).toBe('trial_ending_3d')
    })

    it('sends three marketing emails at most over seven days outside a trial', () => {
        const three = ['team_invite', 'automate_agent', 'automate_agent'].map((key, index) => sent(key as never, { sentAt: ago((2 + index) * DAY), agentId: `a${index}` }))
        expect(pickLifecycleEmail(stopped({ trialEndsAt: null, sent: three }), NOW)).toBeNull()
        expect(pickLifecycleEmail(stopped({ trialEndsAt: null, sent: three.slice(1) }), NOW)?.sequenceKey).toBe('onboarding_resume')
        const lastWeek = three.map(send => ({ ...send, sentAt: ago(8 * DAY) }))
        expect(pickLifecycleEmail(stopped({ trialEndsAt: null, sent: lastWeek }), NOW)?.sequenceKey).toBe('onboarding_resume')
    })

    it('counts only the billing-free emails, and only those of the trial during it', () => {
        // Started a little over two days ago: the founder's note of its first day is past its window.
        const trial = { trialStartedAt: ago(2 * DAY + HOUR), trialEndsAt: ahead(3 * DAY) }
        const beforeTrial = ['team_invite', 'automate_agent', 'automate_agent'].map((key, index) => sent(key as never, { sentAt: ago(3 * DAY + index * HOUR), agentId: `a${index}` }))
        expect(pickLifecycleEmail(stopped({ ...trial, sent: beforeTrial }), NOW)?.sequenceKey).toBe('onboarding_resume')

        const inTrial = beforeTrial.map((send, index) => ({ ...send, sentAt: ago(2 * DAY - (index + 1) * HOUR) }))
        expect(pickLifecycleEmail(stopped({ ...trial, sent: inTrial }), NOW)).toBeNull()

        const billing = [sent('trial_started', { sentAt: ago(2 * DAY - HOUR) }), sent('trial_ending_3d', { sentAt: ago(2 * DAY - 2 * HOUR) }), sent('payment_failed', { sentAt: ago(2 * DAY - 3 * HOUR) })]
        expect(pickLifecycleEmail(stopped({ ...trial, sent: billing }), NOW)?.sequenceKey).toBe('onboarding_resume')
    })
})

describe('workspace_paused', () => {
    const declinedThenPaused = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: false, trialPaymentFailed: true, trialEndsAt: null, paymentFailedAt: ago(2 * DAY), boxesArchivedAt: ago(HOUR), ...overrides })

    it('tells the founder once, when a declined payment pauses the workspace', () => {
        expect(pickLifecycleEmail(declinedThenPaused(), NOW)?.sequenceKey).toBe('workspace_paused')
        expect(pickLifecycleEmail(declinedThenPaused({ isFounder: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(declinedThenPaused({ sent: [sent('workspace_paused', { sentAt: ago(30 * 60_000) })] }), NOW)).toBeNull()
    })

    it('says nothing of a pause no declined payment caused, or of an old one', () => {
        expect(pickLifecycleEmail(declinedThenPaused({ paymentFailedAt: null }), NOW)).toBeNull()
        expect(pickLifecycleEmail(declinedThenPaused({ paymentFailedAt: ago(10 * 60_000) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(declinedThenPaused({ boxesArchivedAt: ago(3 * DAY), paymentFailedAt: ago(4 * DAY) }), NOW)).toBeNull()
    })

    it('says nothing of a decline paid since: `payment_failed_at` stays, the plan is no longer past due', () => {
        expect(pickLifecycleEmail(declinedThenPaused({ trialPaymentFailed: false, paymentFailedAt: ago(60 * DAY) }), NOW)?.sequenceKey).not.toBe('workspace_paused')
    })

    it('tells a workspace paused again, past the notice of its earlier pause', () => {
        const earlier = sent('workspace_paused', { sentAt: ago(40 * DAY) })
        expect(pickLifecycleEmail(declinedThenPaused({ sent: [earlier] }), NOW)?.sequenceKey).toBe('workspace_paused')
    })
})

describe('the emails of the card screen', () => {
    const stopped = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ onboardingCompletedAt: null, onboardingStep: 'trial', signedUpAt: ago(30 * HOUR), trialEndsAt: null, subscriptionEntitled: false, agentCount: 0, ...overrides })

    it('reminds an hour after the card screen, then offers the trial without a card a day after', () => {
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(30 * 60_000) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(2 * HOUR) }), NOW)?.sequenceKey).toBe('card_abandoned_1h')
        const reminded = [sent('card_abandoned_1h', { sentAt: ago(24 * HOUR) })]
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(25 * HOUR + 30 * 60_000), sent: reminded }), NOW)?.sequenceKey).toBe('card_abandoned_24h')
    })

    it('sends only the link once the day of the reminder has passed', () => {
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(26 * HOUR) }), NOW)?.sequenceKey).toBe('card_abandoned_24h')
    })

    it('says nothing once the trial started, to a teammate, or to someone who never saw the card screen', () => {
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(2 * HOUR), onboardingStep: 'engine', trialStartedAt: ago(HOUR), subscriptionEntitled: true }), NOW)?.sequenceKey).not.toMatch(/^card_abandoned/)
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(2 * HOUR), isFounder: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(stopped(), NOW)).toBeNull()
    })

    it('says nothing to a trial refused at the card, a card that already had one: it keeps an end and no start', () => {
        expect(pickLifecycleEmail(stopped({ cardScreenShownAt: ago(2 * HOUR), trialEndsAt: ago(HOUR) }), NOW)?.sequenceKey ?? '').not.toMatch(/^card_abandoned/)
    })
})

describe('more_time', () => {
    const dayOf = (date: Date) => date.toISOString().slice(0, 10)
    const startedAt = ago(4 * DAY + 18 * HOUR)
    const backThreeDays = new Set([dayOf(startedAt), dayOf(new Date(startedAt.getTime() + DAY)), dayOf(new Date(startedAt.getTime() + 2 * DAY))])
    const everythingDone = new Set(['ai_provider', 'work_tool', 'invite', 'payment_method'])
    const lastDay = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ memberCount: 2, trialStartedAt: startedAt, trialEndsAt: ahead(6 * HOUR), stepsDone: everythingDone, activeDays: backThreeDays, sent: [sent('trial_ending_3d', { sentAt: ago(17 * HOUR) })], ...overrides })

    it('offers more days by email on the last day, right after the day-before reminder', () => {
        expect(pickLifecycleEmail(lastDay(), NOW)?.sequenceKey).toBe('more_time')
    })

    it('leaves it to the app for someone who did not come back, has no card, cancelled or took it', () => {
        expect(pickLifecycleEmail(lastDay({ activeDays: new Set([dayOf(startedAt)]) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(lastDay({ stepsDone: new Set(['ai_provider', 'work_tool', 'invite']) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(lastDay({ subscriptionCancelAt: ahead(6 * HOUR) }), NOW)?.sequenceKey).not.toBe('more_time')
        expect(pickLifecycleEmail(lastDay({ moreTimeClaimedAt: ago(HOUR) }), NOW)).toBeNull()
    })

    it('offers them too to someone who launched a coworker but came back only once or twice', () => {
        const once = new Set([dayOf(startedAt)])
        expect(pickLifecycleEmail(lastDay({ activeDays: once, stepsDone: new Set([...everythingDone, 'first_agent']) }), NOW)?.sequenceKey).toBe('more_time')
        expect(pickLifecycleEmail(lastDay({ activeDays: once }), NOW)).toBeNull()
    })

    it('leaves the offer to WhatsApp once its message went, and takes over when the slot of that message closed without it', () => {
        expect(pickLifecycleEmail(lastDay({ whatsappSent: new Map([['trial_more_time', ago(HOUR)]]) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(lastDay({ whatsappSent: new Map([['trial_more_time_light', ago(HOUR)]]) }), NOW)).toBeNull()

        vi.mocked(isTemplateApproved).mockReturnValue(true)
        // The last day opened four hours ago: the message still has two hours to go.
        const justOpened = lastDay({ trialEndsAt: ahead(20 * HOUR), whatsappReachable: true, sent: [sent('trial_ending_3d', { sentAt: ago(HOUR) })] })
        expect(pickLifecycleEmail(justOpened, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...justOpened, whatsappReachable: false }, NOW)?.sequenceKey).toBe('more_time')
        // Eighteen hours in, nothing went on WhatsApp: the email carries it.
        expect(pickLifecycleEmail(lastDay({ whatsappReachable: true }), NOW)?.sequenceKey).toBe('more_time')
        vi.mocked(isTemplateApproved).mockReturnValue(false)
    })

    it('counts among the three marketing emails of the trial', () => {
        const three = ['connect_ai', 'founder_note', 'connect_tool'].map((key, index) => sent(key as never, { sentAt: ago((4 - index) * DAY) }))
        expect(pickLifecycleEmail(lastDay({ sent: [...lastDay().sent, ...three] }), NOW)).toBeNull()
    })
})

describe('connect_ai', () => {
    const trial = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ trialStartedAt: ago(4 * HOUR), trialEndsAt: ahead(4 * DAY), onboardingCompletedAt: ago(5 * HOUR), ...overrides })

    it('asks a trial with no AI for one, three hours in, once its onboarding is done', () => {
        expect(pickLifecycleEmail(trial(), NOW)?.sequenceKey).toBe('connect_ai')
        expect(pickLifecycleEmail(trial({ trialStartedAt: ago(2 * HOUR) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(trial({ onboardingCompletedAt: null, signedUpAt: ago(5 * HOUR) }), NOW)?.sequenceKey).toBe('onboarding_resume')
        expect(pickLifecycleEmail(trial({ stepsDone: new Set(['ai_provider']) }), NOW)).toBeNull()
    })

    it('leaves it to the WhatsApp message first, then follows it a day later if the AI is still missing', () => {
        const sentAt = ago(3 * HOUR)
        expect(pickLifecycleEmail(trial({ whatsappReachable: true, whatsappSent: new Map([['trial_connect_ai', sentAt]]) }), NOW)).toBeNull()
        const dayLater = new Date(sentAt.getTime() + 24 * HOUR + 60_000)
        expect(pickLifecycleEmail(trial({ whatsappReachable: true, whatsappSent: new Map([['trial_connect_ai', sentAt]]) }), dayLater)?.sequenceKey).toBe('connect_ai')
    })
})

describe('the email of the fourth day', () => {
    const atlas = { id: 'agent-1', name: 'Atlas' }
    const trial = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ memberCount: 1, trialStartedAt: ago(3 * DAY + HOUR), trialEndsAt: ahead(2 * DAY), firstAgent: atlas, stepsDone: new Set(['ai_provider']), sent: [sent('connect_ai', { sentAt: ago(3 * DAY) }), sent('founder_note', { sentAt: ago(2 * DAY) })], ...overrides })

    it('asks for a work tool once the AI is in, three days into the trial', () => {
        expect(pickLifecycleEmail(trial(), NOW)?.sequenceKey).toBe('connect_tool')
        expect(pickLifecycleEmail(trial({ trialStartedAt: ago(2 * DAY) }), NOW)).toBeNull()
    })

    it('asks for the team where a tool is connected, then for a task that runs on its own', () => {
        expect(pickLifecycleEmail(trial({ stepsDone: new Set(['ai_provider', 'work_tool']) }), NOW)?.sequenceKey).toBe('team_invite')
        const automate = pickLifecycleEmail(trial({ memberCount: 2, stepsDone: new Set(['ai_provider', 'work_tool']) }), NOW)
        expect(automate).toMatchObject({ sequenceKey: 'automate_agent', agentId: 'agent-1', agentName: 'Atlas' })
        expect(pickLifecycleEmail(trial({ memberCount: 2, stepsDone: new Set(['ai_provider', 'work_tool', 'schedule']) }), NOW)).toBeNull()
    })

    it('sends one of the three per trial, whatever is done after', () => {
        const toolAsked = trial({ stepsDone: new Set(['ai_provider', 'work_tool']), sent: [sent('connect_tool', { sentAt: ago(HOUR) })] })
        expect(pickLifecycleEmail(toolAsked, NOW)).toBeNull()
        const askedLastTrial = trial({ stepsDone: new Set(['ai_provider', 'work_tool']), sent: [sent('connect_tool', { sentAt: ago(40 * DAY) })] })
        expect(pickLifecycleEmail(askedLastTrial, NOW)?.sequenceKey).toBe('team_invite')
    })

    it('writes only to the founder, during the trial', () => {
        expect(pickLifecycleEmail(trial({ isFounder: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(trial({ trialEndsAt: null }), NOW)).toBeNull()
    })
})

describe('the founder note and the onboarding reminder of a trial', () => {
    it('sends the founder note a day into a trial, once', () => {
        const trial = snapshot({ trialStartedAt: ago(DAY + HOUR), trialEndsAt: ahead(4 * DAY), stepsDone: new Set(['ai_provider']) })
        expect(pickLifecycleEmail(trial, NOW)?.sequenceKey).toBe('founder_note')
        expect(pickLifecycleEmail({ ...trial, trialStartedAt: ago(20 * HOUR) }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...trial, sent: [sent('founder_note', { sentAt: ago(HOUR - 1) })] }, NOW)).toBeNull()
    })

    it('sends the founder note a day in even with no AI yet: the receipt of the trial takes no day, so the AI email went at three hours', () => {
        // Started 28 hours ago: the AI email went at three hours in, 25 hours ago, and the note is due.
        const trial = snapshot({ trialStartedAt: ago(DAY + 4 * HOUR), trialEndsAt: ahead(4 * DAY), onboardingCompletedAt: ago(DAY + 5 * HOUR), sent: [sent('trial_started', { sentAt: ago(DAY + 4 * HOUR) }), sent('connect_ai', { sentAt: ago(DAY + HOUR) })] })
        expect(pickLifecycleEmail(trial, NOW)?.sequenceKey).toBe('founder_note')
        expect(pickLifecycleEmail(snapshot({ trialStartedAt: ago(4 * HOUR), trialEndsAt: ahead(4 * DAY), onboardingCompletedAt: ago(5 * HOUR), sent: [sent('trial_started', { sentAt: ago(4 * HOUR) })] }), NOW)?.sequenceKey).toBe('connect_ai')
    })

    it('reminds a trial whose onboarding is unfinished three hours in, in place of connect_ai', () => {
        const unfinished = snapshot({ trialStartedAt: ago(4 * HOUR), trialEndsAt: ahead(4 * DAY), onboardingCompletedAt: null, onboardingStep: 'engine', signedUpAt: ago(5 * HOUR) })
        expect(pickLifecycleEmail(unfinished, NOW)?.sequenceKey).toBe('onboarding_resume')
    })

    it('leaves a signup stopped at the card screen to its own email', () => {
        const atCard = snapshot({ trialEndsAt: null, onboardingCompletedAt: null, onboardingStep: 'trial', agentCount: 0 })
        expect(pickLifecycleEmail(atCard, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...atCard, onboardingStep: 'team' }, NOW)?.sequenceKey).toBe('onboarding_resume')
    })
})


describe('pause_resuming_3d', () => {
    const paused = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(90 * DAY), pauseStartsAt: ago(28 * DAY), pauseEndsAt: ahead(2 * DAY), ...overrides })

    it('tells the founder three days before the pause ends', () => {
        expect(pickLifecycleEmail(paused(), NOW)?.sequenceKey).toBe('pause_resuming_3d')
        expect(pickLifecycleEmail(paused({ pauseEndsAt: ahead(4 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(paused({ isFounder: false }), NOW)).toBeNull()
    })

    it('says nothing of a pause that ends in a cancellation, or that was lifted', () => {
        expect(pickLifecycleEmail(paused({ subscriptionCancelAt: ahead(2 * DAY) }), NOW)?.sequenceKey).not.toBe('pause_resuming_3d')
        expect(pickLifecycleEmail(paused({ pauseStartsAt: null, pauseEndsAt: null }), NOW)).toBeNull()
    })

    it('goes once per pause, and again for a later one', () => {
        expect(pickLifecycleEmail(paused({ sent: [sent('pause_resuming_3d', { sentAt: ago(DAY) })] }), NOW)).toBeNull()
        expect(pickLifecycleEmail(paused({ sent: [sent('pause_resuming_3d', { sentAt: ago(60 * DAY) })] }), NOW)?.sequenceKey).toBe('pause_resuming_3d')
    })
})

describe('switch_to_yearly', () => {
    const lastDays = (count: number) => new Set(Array.from({ length: count }, (_, index) => ago(index * DAY).toISOString().slice(0, 10)))
    // Asked for a review a year ago: the invitation of the second month would otherwise speak first.
    const reviewed = sent('trustpilot_invite', { sentAt: ago(400 * DAY) })
    const monthly = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(90 * DAY), planInterval: 'monthly', firstPaidAt: ago(36 * DAY), activeDays: lastDays(15), ...overrides, sent: [reviewed, ...(overrides.sent ?? [])] })

    it('offers the yearly plan to a monthly subscriber who comes back most days, between day 35 and day 45', () => {
        expect(pickLifecycleEmail(monthly(), NOW)?.sequenceKey).toBe('switch_to_yearly')
        expect(pickLifecycleEmail(monthly({ firstPaidAt: ago(34 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ firstPaidAt: ago(46 * DAY) }), NOW)).toBeNull()
    })

    it('leaves out the occasional user, the yearly and lifetime plans, a plan that ends or pauses, and the members', () => {
        expect(pickLifecycleEmail(monthly({ activeDays: lastDays(14) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ planInterval: 'yearly' }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ planInterval: 'lifetime' }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ subscriptionCancelAt: ahead(10 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ pauseStartsAt: ahead(5 * DAY), pauseEndsAt: ahead(35 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ isFounder: false }), NOW)).toBeNull()
    })

    it('goes once per person, whatever a colleague received', () => {
        expect(pickLifecycleEmail(monthly({ sent: [sent('switch_to_yearly', { sentAt: ago(400 * DAY) })] }), NOW)).toBeNull()
        expect(pickLifecycleEmail(monthly({ sent: [sent('switch_to_yearly', { sentAt: ago(DAY + HOUR), recipientId: 'user-2' })] }), NOW)?.sequenceKey).toBe('switch_to_yearly')
    })
})

describe('referral_invite', () => {
    const lastDays = (count: number) => new Set(Array.from({ length: count }, (_, index) => ago(index * DAY).toISOString().slice(0, 10)))
    const subscriber = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(90 * DAY), planInterval: 'yearly', firstPaidAt: ago(22 * DAY), activeDays: lastDays(10), ...overrides })

    it('sends the link three weeks into paying to a subscriber active 10 days of the last 30', () => {
        expect(pickLifecycleEmail(subscriber(), NOW)?.sequenceKey).toBe('referral_invite')
        expect(pickLifecycleEmail(subscriber({ planInterval: 'monthly' }), NOW)?.sequenceKey).toBe('referral_invite')
        expect(pickLifecycleEmail(subscriber({ firstPaidAt: ago(20 * DAY) }), NOW)).toBeNull()
    })

    it('leaves out the occasional user, a lifetime deal, a plan that ends, and anyone who had it', () => {
        expect(pickLifecycleEmail(subscriber({ activeDays: lastDays(9) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ planInterval: 'lifetime' }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ subscriptionCancelAt: ahead(10 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ trialPaymentFailed: true }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ boxesArchivedAt: ago(DAY) }), NOW)?.sequenceKey ?? null).not.toBe('referral_invite')
        expect(pickLifecycleEmail(subscriber({ sent: [sent('referral_invite', { sentAt: ago(300 * DAY) })] }), NOW)).toBeNull()
    })
})

describe('usage_review', () => {
    const subscriber = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(400 * DAY), planInterval: 'monthly', firstPaidAt: new Date('2026-06-02T12:00:00.000Z'), ...overrides })

    it('reviews each quarter of a plan, counted from its first payment', () => {
        expect(pickLifecycleEmail(subscriber(), NOW)?.sequenceKey).toBe('usage_review_3m')
        expect(pickLifecycleEmail(subscriber({ firstPaidAt: new Date('2026-03-02T12:00:00.000Z') }), NOW)?.sequenceKey).toBe('usage_review_6m')
        expect(pickLifecycleEmail(subscriber({ firstPaidAt: new Date('2025-09-01T12:00:00.000Z') }), NOW)?.sequenceKey).toBe('usage_review_12m')
        expect(pickLifecycleEmail(subscriber({ firstPaidAt: new Date('2026-07-02T12:00:00.000Z') }), NOW)).toBeNull()
    })

    it('counts a lifetime deal from its redeem, never in its first 60 days', () => {
        const lifetime = subscriber({ planInterval: 'lifetime', firstPaidAt: null, lifetimeSince: new Date('2026-06-02T12:00:00.000Z') })
        expect(pickLifecycleEmail(lifetime, NOW)?.sequenceKey).toBe('usage_review_3m')
        expect(pickLifecycleEmail({ ...lifetime, lifetimeSince: null }, NOW)).toBeNull()
    })

    it('goes to the founder of a plan that renews, once per quarter', () => {
        expect(pickLifecycleEmail(subscriber({ isFounder: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ subscriptionCancelAt: ahead(10 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ trialPaymentFailed: true }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ boxesArchivedAt: ago(DAY) }), NOW)?.sequenceKey ?? '').not.toMatch(/^usage_review/)
        expect(pickLifecycleEmail(subscriber({ sent: [sent('usage_review_3m', { sentAt: ago(2 * DAY), recipientId: 'user-2' })] }), NOW)).toBeNull()
    })
})

describe('usage_drop', () => {
    const daysAgo = (...offsets: number[]) => new Set(offsets.map(offset => ago(offset * DAY).toISOString().slice(0, 10)))
    const dropped = daysAgo(8, 9, 10, 12, 15, 16, 19, 22, 24)
    const subscriber = (overrides: Partial<LifecycleSnapshot> = {}) =>
        snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(400 * DAY), planInterval: 'monthly', firstPaidAt: ago(50 * DAY), activeDays: dropped, ...overrides })

    it('writes to a subscriber of a month or more whose last week fell under half their usual one', () => {
        expect(pickLifecycleEmail(subscriber(), NOW)?.sequenceKey).toBe('usage_drop')
        expect(pickLifecycleEmail(subscriber({ activeDays: daysAgo(1, 2, 3, 8, 9, 10, 12, 15, 16, 19, 22, 24) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ firstPaidAt: ago(29 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ planInterval: 'lifetime' }), NOW)).toBeNull()
    })

    it('waits a month between two, counting only what this person got', () => {
        expect(pickLifecycleEmail(subscriber({ sent: [sent('usage_drop', { sentAt: ago(29 * DAY) })] }), NOW)).toBeNull()
        expect(pickLifecycleEmail(subscriber({ sent: [sent('usage_drop', { sentAt: ago(31 * DAY) })] }), NOW)?.sequenceKey).toBe('usage_drop')
        expect(pickLifecycleEmail(subscriber({ sent: [sent('usage_drop', { sentAt: ago(2 * DAY), recipientId: 'user-2' })] }), NOW)?.sequenceKey).toBe('usage_drop')
    })
})

describe('the agency emails', () => {
    const agency = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ agencySignal: true, signedUpAt: ago(7 * DAY + HOUR), trialEndsAt: ago(DAY), ...overrides })

    it('sends the white label a week after signing up, to an account that looks like an agency only', () => {
        expect(pickLifecycleEmail(agency(), NOW)?.sequenceKey).toBe('agency_white_label')
        expect(pickLifecycleEmail(agency({ agencySignal: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(agency({ signedUpAt: ago(6 * DAY) }), NOW)).toBeNull()
        expect(pickLifecycleEmail(agency({ isFounder: false }), NOW)).toBeNull()
        expect(pickLifecycleEmail(agency({ inOrganization: true }), NOW)).toBeNull()
    })

    it('writes once three days after the founder asked to cancel', () => {
        const cancelling = agency({ signedUpAt: ago(40 * DAY), cancelRequestedAt: ago(3 * DAY + HOUR), subscriptionCancelAt: ahead(10 * DAY), subscriptionPaid: true })
        expect(pickLifecycleEmail(cancelling, NOW)?.sequenceKey).toBe('agency_cancelled')
        expect(pickLifecycleEmail({ ...cancelling, isFounder: false }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...cancelling, cancelRequestedAt: ago(2 * DAY) }, NOW)).toBeNull()
    })
})

describe('trustpilot_invite', () => {
    const backOn = (count: number) => new Set(Array.from({ length: count }, (_, index) => ago(index * DAY).toISOString().slice(0, 10)))
    const customer = (overrides: Partial<LifecycleSnapshot> = {}) => snapshot({ subscriptionEntitled: true, subscriptionPaid: true, trialEndsAt: ago(400 * DAY), activeDays: backOn(10), ...overrides })

    it('asks a power user only: back on 8 days of the last 14, no payment declined this week', () => {
        const due = customer({ planInterval: 'yearly', firstPaidAt: ago(31 * DAY) })
        expect(pickLifecycleEmail({ ...due, activeDays: backOn(8) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, activeDays: backOn(7) }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, paymentFailedAt: ago(3 * DAY) }, NOW)).toBeNull()
    })

    it('asks a monthly customer three days after the second payment', () => {
        expect(pickLifecycleEmail(customer({ planInterval: 'monthly', firstPaidAt: new Date('2026-07-30T12:00:00.000Z') }), NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail(customer({ planInterval: 'monthly', firstPaidAt: new Date('2026-08-02T12:00:00.000Z') }), NOW)).toBeNull()
    })

    it('asks a yearly customer a month in, and a lifetime deal 45 days in', () => {
        expect(pickLifecycleEmail(customer({ planInterval: 'yearly', firstPaidAt: ago(31 * DAY) }), NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail(customer({ planInterval: 'lifetime', lifetimeSince: ago(46 * DAY) }), NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail(customer({ planInterval: 'lifetime', lifetimeSince: ago(40 * DAY) }), NOW)).toBeNull()
    })

    it('asks whatever the customer thinks, a plan set to cancel included, but only once the second payment went through', () => {
        const due = customer({ planInterval: 'monthly', firstPaidAt: new Date('2026-07-30T12:00:00.000Z') })
        expect(pickLifecycleEmail({ ...due, subscriptionCancelAt: ahead(20 * DAY) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, trialPaymentFailed: true }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, paymentFailedAt: ago(90 * DAY) }, NOW)?.sequenceKey).toBe('trustpilot_invite')
        expect(pickLifecycleEmail({ ...due, subscriptionEntitled: false }, NOW)).toBeNull()
        expect(pickLifecycleEmail({ ...due, pauseStartsAt: new Date('2026-08-30T12:00:00.000Z'), pauseEndsAt: ahead(30 * DAY) }, NOW)).toBeNull()
    })

    it('asks once per person, for life', () => {
        const due = customer({ planInterval: 'yearly', firstPaidAt: ago(31 * DAY), sent: [sent('trustpilot_invite', { sentAt: ago(700 * DAY) })] })
        expect(pickLifecycleEmail(due, NOW)).toBeNull()
    })
})
