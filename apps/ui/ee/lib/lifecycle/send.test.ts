import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RERUN_BRAND } from '@rerun/contracts'
import { captureServer } from '@rerun/analytics/server'
import { stripe } from '@/ee/lib/billing/stripe'
import { emailBoardBanner } from '@/lib/email/board-banner'
import * as emails from '@/ee/lib/email/lifecycle-emails'
import { RETRIABLE_MARKER } from '@/lib/email/throttle'
import { fakeSupabase } from '@/test/supabase-fake'
import type { LifecycleCandidate, LifecycleSnapshot } from './decide'
import type { UserRow, WorkspaceRow } from './discovery'
import { loadRecipient } from './recipient'
import { deliverLifecycleEmail, lifecycleSkipReason, type DeliverInput } from './send'
import type { LifecycleSequenceKey } from './sequences'
import { LIFECYCLE_SEQUENCES } from './sequences'
import { recordLifecycleEmail } from './store'

const { BANNER, founder } = vi.hoisted(() => ({
    BANNER: 'https://app.rerun.build/og/board?sig=banner',
    founder: { sender: null as { address: string; names: { en: string } } | null },
}))
const FOUNDER = { address: 'theo@mail.test', names: { en: 'Théo' } }

vi.mock('@rerun/cloud/senders', async importOriginal => ({
    ...(await importOriginal<typeof import('@rerun/cloud/senders')>()),
    get FOUNDER_SENDER() {
        return founder.sender
    },
}))

vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('@rerun/analytics/server', () => ({ captureServer: vi.fn().mockResolvedValue(undefined), deterministicUuid: (seed: string) => `uuid:${seed}` }))
vi.mock('@/ee/lib/email/lifecycle-emails', () => ({
    sendAgencyWhiteLabelEmail: vi.fn(),
    sendAgentIdleEmail: vi.fn(),
    sendAgentRecommendationsEmail: vi.fn(),
    sendArchiveExpiringEmail: vi.fn(),
    sendWorkspacePausedEmail: vi.fn(),
    sendAutomateAgentEmail: vi.fn(),
    sendConnectAiEmail: vi.fn(),
    sendConnectToolEmail: vi.fn(),
    sendMoreTimeEmail: vi.fn(),
    sendCardAbandonedEmail: vi.fn(),
    sendFounderNoteEmail: vi.fn(),
    sendOnboardingResumeEmail: vi.fn(),
    sendOrganizationCheckoutAbandonedEmail: vi.fn(),
    sendPauseResumingEmail: vi.fn(),
    sendReferralInviteEmail: vi.fn(),
    sendRenewalReminderEmail: vi.fn(),
    sendSubscriptionEndingEmail: vi.fn(),
    sendSwitchToYearlyEmail: vi.fn(),
    sendTeamInviteEmail: vi.fn(),
    sendTrialEndedEmail: vi.fn(),
    sendTrialEndingEmail: vi.fn(),
    sendTrialFinalNoticeEmail: vi.fn(),
    sendTrustpilotInviteEmail: vi.fn(),
    sendUsageDropEmail: vi.fn(),
    sendUsageReviewEmail: vi.fn(),
}))
vi.mock('@/lib/templates/email-card', () => ({ warmTemplateEmailCards: vi.fn() }))
vi.mock('@/lib/templates/recommend', () => ({ loadRecommendCandidates: vi.fn(), recommendTemplates: vi.fn() }))
vi.mock('@/lib/brand/workspace', async () => ({ workspaceBrand: async () => (await import('@rerun/contracts')).RERUN_BRAND }))
vi.mock('./recipient', () => ({ loadRecipient: vi.fn() }))
vi.mock('@/lib/email/board-banner', () => ({ BANNER_WARM_BACKGROUND_MS: 0, emailBoardBanner: vi.fn(async () => BANNER) }))
vi.mock('./store', () => ({ recordLifecycleEmail: vi.fn() }))

const NOW = new Date('2026-09-20T12:00:00.000Z')
const HOUR = 60 * 60_000

const SEND_FNS = Object.values(emails).filter(value => typeof value === 'function') as ReturnType<typeof vi.fn>[]

function candidate(sequenceKey: LifecycleSequenceKey, overrides: Partial<LifecycleCandidate> = {}): LifecycleCandidate {
    return { sequenceKey, userId: 'user-1', workspaceId: 1, agentId: null, agentName: null, category: LIFECYCLE_SEQUENCES[sequenceKey].category, urgent: LIFECYCLE_SEQUENCES[sequenceKey].urgent, ...overrides }
}

function snapshot(overrides: Partial<LifecycleSnapshot> = {}): LifecycleSnapshot {
    return {
        userId: 'user-1',
        workspaceId: 1,
        isFounder: true,
        storeBilled: false,
        signedUpAt: null,
        lastActiveAt: null,
        trialStartedAt: null,
        onboardingStep: null,
        onboardingCompletedAt: null,
        trialEndsAt: null,
        subscriptionEntitled: true,
        trialLapsed: false,
        trialPaymentFailed: false,
        subscriptionPaid: false,
        firstPaidAt: null,
        planInterval: null,
        lifetimeSince: null,
        agencySignal: false,
        inOrganization: false,
        organizationCheckout: null,
        cancelRequestedAt: null,
        subscriptionCancelAt: null,
        boxesArchivedAt: null,
        paymentFailedAt: null,
        pausedArchive: null,
        pauseStartsAt: null,
        pauseEndsAt: null,
        renewalReminderAt: null,
        memberCount: 1,
        agentCount: 0,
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

const user: UserRow = { id: 'user-1', workspace_id: 1, signed_up_at: null, email_notification_prefs: null }
const workspace: WorkspaceRow = {
    id: 1,
    name: 'Acme',
    billing_currency: 'usd',
    trial_started_at: null,
    trial_ends_at: null,
    trial_more_time_at: null,
    subscription_status: 'trialing',
    subscription_cancel_at: null,
    subscription_cancel_requested_at: null,
    payment_failed_at: null,
    organization_id: null,
    first_paid_at: null,
    stripe_customer_id: 'cus_1',
    stripe_subscription_id: 'sub_1',
    current_period_end: null,
    onboarded_at: null,
    renewal_reminder_at: null,
    renewal_reminder_user_id: null,
    pause_starts_at: null,
    pause_ends_at: null,
    plan: 'base',
    stripe_price_id: null,
    billing_provider: 'stripe',
    boxes_archived_at: null,
    onboarding_answers: null,
}

function input(sequenceKey: LifecycleSequenceKey, overrides: { candidate?: Partial<LifecycleCandidate>; snapshot?: Partial<LifecycleSnapshot>; workspace?: Partial<WorkspaceRow> } = {}): DeliverInput {
    return { candidate: candidate(sequenceKey, overrides.candidate), snapshot: snapshot(overrides.snapshot), user, workspace: { ...workspace, ...overrides.workspace }, agentName: null, now: NOW }
}

function deliver(value: DeliverInput) {
    return deliverLifecycleEmail(fakeSupabase().client, value)
}

describe('deliverLifecycleEmail', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('UNSUBSCRIBE_SECRET', 'secret')
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(loadRecipient).mockResolvedValue({ email: 'ada@example.com', firstName: 'Ada' })
        vi.mocked(recordLifecycleEmail).mockResolvedValue('recorded')
        for (const send of SEND_FNS) send.mockResolvedValue({ ok: true, id: 'email_1' })
        founder.sender = FOUNDER
    })
    afterEach(() => vi.unstubAllEnvs())

    it('sends, records and reports the send', async () => {
        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: true })

        expect(emails.sendOnboardingResumeEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ada@example.com' }), expect.objectContaining({ firstName: 'Ada' }))
        expect(recordLifecycleEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sequenceKey: 'onboarding_resume' }), 'sent', { emailId: 'email_1' })
        expect(captureServer).toHaveBeenCalledWith('ada@example.com', 'lifecycle_email_sent', { sequence: 'onboarding_resume', category: 'product' }, { uuid: 'uuid:lifecycle_email_sent:email_1', workspaceId: 1 })
    })

    it('does nothing for an account without an address', async () => {
        vi.mocked(loadRecipient).mockResolvedValue(null)

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: 'no address' })
        expect(recordLifecycleEmail).not.toHaveBeenCalled()
    })

    it('records nothing on a retriable failure, so the next tick tries again', async () => {
        vi.mocked(emails.sendOnboardingResumeEmail).mockResolvedValue({ ok: false, error: `${RETRIABLE_MARKER}slow down` })

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: `${RETRIABLE_MARKER}slow down` })
        expect(recordLifecycleEmail).not.toHaveBeenCalled()
    })

    it('records a failed row on a permanent failure, which keeps the slot', async () => {
        vi.mocked(emails.sendOnboardingResumeEmail).mockResolvedValue({ ok: false, error: 'rejected: bad address' })

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: 'rejected: bad address' })
        expect(recordLifecycleEmail).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'failed', { error: 'rejected: bad address' })
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('records nothing when Resend is not configured', async () => {
        vi.mocked(emails.sendOnboardingResumeEmail).mockResolvedValue({ ok: true, id: null, skipped: true })

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: 'no Resend key' })
        expect(recordLifecycleEmail).not.toHaveBeenCalled()
    })

    it('reports a send another tick already recorded as not sent', async () => {
        vi.mocked(recordLifecycleEmail).mockResolvedValue('duplicate')

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: 'already recorded' })
        expect(captureServer).not.toHaveBeenCalled()
    })

    it('still reports the send when analytics fails', async () => {
        vi.mocked(captureServer).mockRejectedValueOnce(new Error('posthog down'))

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: true })
    })

    it('does not report sent when recording the send keeps failing, since the next tick re-sends it', async () => {
        vi.mocked(recordLifecycleEmail).mockResolvedValue('failed')

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: false, reason: 'delivered but not recorded, the next sweep may send it again' })
        expect(recordLifecycleEmail).toHaveBeenCalledTimes(2)
        expect(captureServer).toHaveBeenCalledOnce()
    })

    it('records the send on the second try after a passing failure', async () => {
        vi.mocked(recordLifecycleEmail).mockResolvedValueOnce('failed').mockResolvedValueOnce('recorded')

        await expect(deliver(input('onboarding_resume'))).resolves.toEqual({ sent: true })
        expect(recordLifecycleEmail).toHaveBeenCalledTimes(2)
    })

    // The runs of the workspace: those of its routines that worked, and the failures of the week.
    const withRuns = ({ routines, failures }: { routines: number; failures: number }) =>
        fakeSupabase((table, calls) => (table === 'notifications' ? { count: calls.some(call => call.method === 'eq' && call.args[0] === 'kind' && call.args[1] === 'error') ? failures : routines } : undefined)).client

    it('asks for the review on Trustpilot, with nothing in exchange, once a routine worked and nothing broke', async () => {
        await expect(deliverLifecycleEmail(withRuns({ routines: 3, failures: 0 }), input('trustpilot_invite'))).resolves.toEqual({ sent: true })
        expect(emails.sendTrustpilotInviteEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ada@example.com' }), { firstName: 'Ada', reviewUrl: 'https://www.trustpilot.com/evaluate/rerun.build' })
    })

    it('asks for no review where no founder writes', async () => {
        founder.sender = null

        await expect(deliverLifecycleEmail(withRuns({ routines: 3, failures: 0 }), input('trustpilot_invite'))).resolves.toEqual({ sent: false, reason: 'no founder writes here' })
        expect(emails.sendTrustpilotInviteEmail).not.toHaveBeenCalled()
    })

    it('says why an email would not go, without sending nor recording anything', async () => {
        await expect(lifecycleSkipReason(withRuns({ routines: 3, failures: 0 }), input('trustpilot_invite'))).resolves.toBeNull()
        await expect(lifecycleSkipReason(withRuns({ routines: 3, failures: 1 }), input('trustpilot_invite'))).resolves.toBe('a coworker broke this week')
        expect(emails.sendTrustpilotInviteEmail).not.toHaveBeenCalled()
        expect(recordLifecycleEmail).not.toHaveBeenCalled()
    })

    it('leaves out a workspace whose routines did not work lately, or whose coworker broke this week', async () => {
        await expect(deliverLifecycleEmail(withRuns({ routines: 0, failures: 0 }), input('trustpilot_invite'))).resolves.toEqual({ sent: false, reason: 'no routine worked lately' })
        await expect(deliverLifecycleEmail(withRuns({ routines: 3, failures: 1 }), input('trustpilot_invite'))).resolves.toEqual({ sent: false, reason: 'a coworker broke this week' })
        expect(emails.sendTrustpilotInviteEmail).not.toHaveBeenCalled()
    })

    const leftCheckout = { snapshot: { organizationCheckout: { startedAt: new Date(NOW.getTime() - 2 * HOUR), name: 'Studio & Co', workspaces: 10, organizationId: null as string | null, clientName: null as string | null, planStarted: false } } }
    const owning = (owners: number) => fakeSupabase(table => (table === 'organization_members' ? { data: Array.from({ length: owners }, () => ({ organization_id: 'org-1' })) } : undefined)).client

    it('brings an agency back to its organization form, filled in with what it chose', async () => {
        await expect(deliverLifecycleEmail(owning(0), input('organization_checkout_1h', leftCheckout))).resolves.toEqual({ sent: true })
        expect(emails.sendOrganizationCheckoutAbandonedEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'ada@example.com' }), {
            variant: 'reminder',
            organizationName: 'Studio & Co',
            clientName: null,
            actionUrl: 'https://app.rerun.build/organization/start?name=Studio+%26+Co&workspaces=10',
        })
        await deliverLifecycleEmail(owning(0), input('organization_checkout_24h', leftCheckout))
        expect(emails.sendOrganizationCheckoutAbandonedEmail).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ variant: 'lastCall' }))
        expect(captureServer).toHaveBeenCalledWith('ada@example.com', 'lifecycle_email_sent', { sequence: 'organization_checkout_24h', category: 'product' }, expect.anything())
    })

    it('brings an agency whose organization is open back to its console, until its trial starts', async () => {
        const waiting = { snapshot: { organizationCheckout: { ...leftCheckout.snapshot.organizationCheckout, organizationId: 'org-1', clientName: 'Globex' } } }
        const withPlan = (subscription: string | null) => fakeSupabase(table => (table === 'organizations' ? { data: { stripe_subscription_id: subscription } } : undefined)).client
        await expect(deliverLifecycleEmail(withPlan(null), input('organization_checkout_1h', waiting))).resolves.toEqual({ sent: true })
        expect(emails.sendOrganizationCheckoutAbandonedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ clientName: 'Globex', actionUrl: 'https://app.rerun.build/organization/workspaces/new' }))
        await expect(deliverLifecycleEmail(withPlan('sub_1'), input('organization_checkout_24h', waiting))).resolves.toEqual({ sent: false, reason: 'organization open' })
    })

    it('drops the reminder once the organization opened, or while that cannot be read', async () => {
        await expect(deliverLifecycleEmail(owning(1), input('organization_checkout_24h', leftCheckout))).resolves.toEqual({ sent: false, reason: 'organization open' })
        const unreadable = fakeSupabase(table => (table === 'organization_members' ? { data: null, error: { message: 'down' } } : undefined)).client
        await expect(deliverLifecycleEmail(unreadable, input('organization_checkout_1h', leftCheckout))).resolves.toEqual({ sent: false, reason: 'organization unknown' })
        expect(emails.sendOrganizationCheckoutAbandonedEmail).not.toHaveBeenCalled()
        expect(recordLifecycleEmail).not.toHaveBeenCalled()
    })

    describe('skips', () => {
        it('drops a trial countdown once the trial is over', async () => {
            const over = { snapshot: { trialEndsAt: new Date(NOW.getTime() - HOUR) } }

            await expect(deliver(input('trial_ending_3d', over))).resolves.toEqual({ sent: false, reason: 'trial already over' })
            await expect(deliver(input('trial_ending_2h', over))).resolves.toEqual({ sent: false, reason: 'trial already over' })
            expect(emails.sendTrialEndingEmail).not.toHaveBeenCalled()
            expect(emails.sendTrialFinalNoticeEmail).not.toHaveBeenCalled()
            expect(recordLifecycleEmail).not.toHaveBeenCalled()
        })

        it('drops a trial email for a workspace without a trial', async () => {
            await expect(deliver(input('trial_ending_3d'))).resolves.toEqual({ sent: false, reason: 'no trial' })
            await expect(deliver(input('trial_ended'))).resolves.toEqual({ sent: false, reason: 'no trial' })
        })

        it('drops a subscription countdown whose cancellation was withdrawn', async () => {
            await expect(deliver(input('subscription_ending_3d'))).resolves.toEqual({ sent: false, reason: 'cancellation withdrawn' })
            expect(emails.sendSubscriptionEndingEmail).not.toHaveBeenCalled()
        })

        it('drops a renewal reminder once the plan no longer renews', async () => {
            const renewing = { workspace: { current_period_end: new Date(NOW.getTime() + 7 * 24 * HOUR).toISOString() } }

            await expect(deliver(input('renewal_reminder_7d', { ...renewing, snapshot: { subscriptionPaid: true, subscriptionCancelAt: new Date(NOW.getTime() + 7 * 24 * HOUR) } }))).resolves.toEqual({ sent: false, reason: 'no longer renewing' })
            await expect(deliver(input('renewal_reminder_7d', { ...renewing, snapshot: { subscriptionPaid: false } }))).resolves.toEqual({ sent: false, reason: 'no longer renewing' })
            expect(emails.sendRenewalReminderEmail).not.toHaveBeenCalled()
        })

        it('drops the end-of-pause notice once the pause was lifted, or the plan will not bill again', async () => {
            const paused = { pause_starts_at: '2026-08-20T12:00:00.000Z', pause_ends_at: '2026-09-22T12:00:00.000Z' }

            await expect(deliver(input('pause_resuming_3d', { snapshot: { subscriptionPaid: true } }))).resolves.toEqual({ sent: false, reason: 'no longer paused' })
            await expect(deliver(input('pause_resuming_3d', { workspace: paused, snapshot: { subscriptionPaid: true, subscriptionCancelAt: new Date('2026-09-22T12:00:00.000Z') } }))).resolves.toEqual({ sent: false, reason: 'not coming back' })
            expect(emails.sendPauseResumingEmail).not.toHaveBeenCalled()
        })

        it('drops the yearly offer unless Stripe bills a monthly plan at list prices that renews', async () => {
            const monthly = { status: 'active', cancel_at_period_end: false, pause_collection: null, items: { data: [{ price: { id: 'price_base', recurring: { interval: 'month' } } }] } }
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce({ ...monthly, cancel_at_period_end: true } as never)
            await expect(deliver(input('switch_to_yearly'))).resolves.toEqual({ sent: false, reason: 'not a monthly plan at list prices that renews' })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce({ ...monthly, pause_collection: { behavior: 'void', resumes_at: 1 } } as never)
            await expect(deliver(input('switch_to_yearly'))).resolves.toEqual({ sent: false, reason: 'not a monthly plan at list prices that renews' })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce({ ...monthly, discounts: ['di_1'] } as never)
            await expect(deliver(input('switch_to_yearly'))).resolves.toEqual({ sent: false, reason: 'not a monthly plan at list prices that renews' })
            vi.mocked(stripe.subscriptions.retrieve).mockRejectedValueOnce(new Error('down'))
            await expect(deliver(input('switch_to_yearly'))).resolves.toEqual({ sent: false, reason: 'not a monthly plan at list prices that renews' })
            expect(emails.sendSwitchToYearlyEmail).not.toHaveBeenCalled()
        })

        it('drops the referral link once there is no plan left to take the months off', async () => {
            await expect(deliver(input('referral_invite', { snapshot: { subscriptionPaid: false } }))).resolves.toEqual({ sent: false, reason: 'no plan to take the months off' })
            await expect(deliver(input('referral_invite', { snapshot: { subscriptionPaid: true, subscriptionCancelAt: new Date(NOW.getTime() + 5 * 24 * HOUR) } }))).resolves.toEqual({ sent: false, reason: 'no plan to take the months off' })
            expect(emails.sendReferralInviteEmail).not.toHaveBeenCalled()
        })

        it('drops the quarterly review of a plan that is over or ending', async () => {
            await expect(deliver(input('usage_review_3m', { snapshot: { subscriptionPaid: false } }))).resolves.toEqual({ sent: false, reason: 'no plan running' })
            await expect(deliver(input('usage_review_6m', { snapshot: { subscriptionPaid: true, subscriptionCancelAt: new Date(NOW.getTime() + 5 * 24 * HOUR) } }))).resolves.toEqual({ sent: false, reason: 'no plan running' })
            expect(emails.sendUsageReviewEmail).not.toHaveBeenCalled()
        })

        it('drops the usage drop email of a plan that is over or ending', async () => {
            await expect(deliver(input('usage_drop', { snapshot: { subscriptionPaid: false } }))).resolves.toEqual({ sent: false, reason: 'no plan running' })
            expect(emails.sendUsageDropEmail).not.toHaveBeenCalled()
        })

        it('drops the agency email about a cancellation once it is withdrawn', async () => {
            await expect(deliver(input('agency_cancelled'))).resolves.toEqual({ sent: false, reason: 'cancellation withdrawn' })
            expect(emails.sendAgencyWhiteLabelEmail).not.toHaveBeenCalled()
        })

        it('drops the idle nudge when the agent has run since', async () => {
            await expect(deliver(input('agent_idle', { candidate: { agentId: 'agent-1' } }))).resolves.toEqual({ sent: false, reason: 'coworker no longer idle' })
            expect(emails.sendAgentIdleEmail).not.toHaveBeenCalled()
            expect(emailBoardBanner).not.toHaveBeenCalled()
        })

        it('drops the card-screen emails once the trial started', async () => {
            await expect(deliver(input('card_abandoned_24h', { snapshot: { onboardingStep: 'engine', trialStartedAt: new Date(NOW.getTime() - HOUR) } }))).resolves.toEqual({ sent: false, reason: 'past the card screen' })
            expect(emails.sendCardAbandonedEmail).not.toHaveBeenCalled()
        })

        it('drops the offer of the last day once it no longer applies', async () => {
            await expect(deliver(input('more_time'))).resolves.toEqual({ sent: false, reason: 'offer no longer applies' })
            expect(emails.sendMoreTimeEmail).not.toHaveBeenCalled()
        })

        it('drops the fourth-day email once its action is done', async () => {
            await expect(deliver(input('connect_tool', { snapshot: { stepsDone: new Set(['work_tool']) } }))).resolves.toEqual({ sent: false, reason: 'a work tool is connected' })
            await expect(deliver(input('team_invite', { snapshot: { memberCount: 2 } }))).resolves.toEqual({ sent: false, reason: 'the team is in' })
            await expect(deliver(input('automate_agent'))).resolves.toEqual({ sent: false, reason: 'no coworker' })
        })

        it('drops the archive expiry notice for a workspace no longer paused', async () => {
            await expect(deliver(input('workspace_archive_expiring'))).resolves.toEqual({ sent: false, reason: 'not paused' })
            expect(emails.sendArchiveExpiringEmail).not.toHaveBeenCalled()
        })

        it('never sends the trial receipt from the sweeper', async () => {
            await expect(deliver(input('trial_started'))).resolves.toEqual({ sent: false, reason: 'sent inline, never from the sweeper' })
        })
    })

    describe('unsubscribe link', () => {
        it('leaves it out of a mandatory end-of-access notice', async () => {
            vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)
            vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
            await deliver(input('trial_ending_3d', { snapshot: { trialEndsAt: new Date(NOW.getTime() + 20 * HOUR) } }))

            expect(emails.sendTrialEndingEmail).toHaveBeenCalledWith({ to: 'ada@example.com', unsubscribeUrl: null, locale: 'en', brand: RERUN_BRAND }, expect.objectContaining({ daysLeft: 1 }))
        })

        it('scopes it to the category of an optional email', async () => {
            await deliver(input('onboarding_resume'))

            const [recipient] = vi.mocked(emails.sendOnboardingResumeEmail).mock.calls[0]
            expect(recipient.unsubscribeUrl).toMatch(/&category=product$/)
        })
    })

    it('writes to an account in the language it picked, dates included', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
        const db = fakeSupabase(table => (table === 'users' ? { data: { locale: 'fr' } } : undefined))
        await deliverLifecycleEmail(db.client, input('trial_ending_3d', { snapshot: { trialEndsAt: new Date(NOW.getTime() + 20 * HOUR) } }))

        expect(emails.sendTrialEndingEmail).toHaveBeenCalledWith({ to: 'ada@example.com', unsubscribeUrl: null, locale: 'fr', brand: RERUN_BRAND }, expect.objectContaining({ trialEndsLabel: '21 septembre' }))
    })

    it('sends the idle nudge for an agent that is still idle', async () => {
        const at = new Date(NOW.getTime() - 26 * HOUR)

        await expect(deliver(input('agent_idle', { candidate: { agentId: 'agent-1' }, snapshot: { idleAgents: [{ id: 'agent-1', name: 'Scout', at }] } }))).resolves.toEqual({ sent: true })
        expect(emails.sendAgentIdleEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ agentName: 'Scout', createdLabel: 'yesterday', boardUrl: BANNER }))
        expect(emailBoardBanner).toHaveBeenCalledWith(expect.anything(), 1, { 'agent-1': 'idle' }, expect.any(Number), RERUN_BRAND)
    })

    it('links the open invoice when the first charge was declined', async () => {
        vi.mocked(stripe.invoices.list).mockResolvedValue({ data: [{ hosted_invoice_url: 'https://pay.stripe.test/in_1' }] } as never)

        await deliver(input('trial_ended', { snapshot: { trialEndsAt: new Date(NOW.getTime() - HOUR), trialPaymentFailed: true } }))

        expect(emails.sendTrialEndedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reason: 'payment_failed', billingUrl: 'https://pay.stripe.test/in_1' }))
    })

    it('sends a store trial whose renewal was declined to the Billing page, never to an old Stripe invoice', async () => {
        vi.mocked(stripe.invoices.list).mockResolvedValue({ data: [{ hosted_invoice_url: 'https://pay.stripe.test/in_1' }] } as never)

        await deliver(input('trial_ended', { snapshot: { trialEndsAt: new Date(NOW.getTime() - HOUR), trialPaymentFailed: true, storeBilled: true } }))

        expect(stripe.invoices.list).not.toHaveBeenCalled()
        expect(emails.sendTrialEndedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ reason: 'payment_failed', billingUrl: expect.stringMatching(/\/\?billing=1$/) }))
    })

    it('gives a declined first charge the day the teardown counts, from the charge and not from the send', async () => {
        const declinedAt = new Date(NOW.getTime() - HOUR).toISOString()

        await deliver(input('trial_ended', { snapshot: { trialEndsAt: new Date(NOW.getTime() - 2 * HOUR), trialPaymentFailed: true }, workspace: { payment_failed_at: declinedAt } }))

        expect(emails.sendTrialEndedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ pausedLabel: '21 September, 11:00 UTC' }))
    })

    it('measures the days left on a subscription countdown instead of reading the rung name', async () => {
        await deliver(input('subscription_ending_7d', { snapshot: { subscriptionCancelAt: new Date(NOW.getTime() + 5 * 24 * HOUR) } }))

        expect(emails.sendSubscriptionEndingEmail).toHaveBeenCalledWith(expect.anything(), 'subscription_ending_7d', expect.objectContaining({ daysLeft: 5 }))
    })

    it('dates the archive expiry notice from the archive itself', async () => {
        const archivedAt = new Date('2026-06-24T09:30:00.000Z')
        const pausedArchive = { archivedAt, expiresAt: new Date('2026-09-22T09:30:00.000Z') }

        await deliver(input('workspace_archive_expiring', { snapshot: { boxesArchivedAt: archivedAt, pausedArchive, agentCount: 3 } }))

        expect(emails.sendArchiveExpiringEmail).toHaveBeenCalledWith(
            { to: 'ada@example.com', unsubscribeUrl: null, locale: 'en', brand: RERUN_BRAND },
            { workspaceName: 'Acme', pausedLabel: '24 June', deletionLabel: '22 September', agentCount: 3, billingUrl: expect.stringMatching(/\/\?billing=1$/), boardUrl: BANNER },
        )
        expect(emailBoardBanner).toHaveBeenCalledWith(expect.anything(), 1, 'offline', expect.any(Number), RERUN_BRAND)
    })

    it('tells a lapsed trial when it is paused and until when it is saved', async () => {
        await deliver(input('trial_ended', { snapshot: { trialEndsAt: new Date(NOW.getTime() - HOUR) } }))

        expect(emails.sendTrialEndedEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ pausedLabel: '20 September, 14:00 UTC', keptUntilLabel: '19 December' }))
    })

    it('quotes the renewal date and the amount Stripe will charge', async () => {
        vi.mocked(stripe.invoices.createPreview).mockResolvedValue({ amount_due: 5880, currency: 'usd' } as never)

        await deliver(input('renewal_reminder_7d', { snapshot: { subscriptionPaid: true }, workspace: { current_period_end: '2026-09-27T12:00:00.000Z' } }))

        expect(stripe.invoices.createPreview).toHaveBeenCalledWith({ subscription: 'sub_1' })
        expect(emails.sendRenewalReminderEmail).toHaveBeenCalledWith({ to: 'ada@example.com', unsubscribeUrl: null, locale: 'en', brand: RERUN_BRAND }, expect.objectContaining({ renewsLabel: '27 September', daysLeft: 7, amountLabel: '$58.80' }))
    })

    it('still sends the renewal reminder when Stripe cannot quote the amount', async () => {
        vi.mocked(stripe.invoices.createPreview).mockRejectedValue(new Error('stripe down'))

        await deliver(input('renewal_reminder_7d', { snapshot: { subscriptionPaid: true }, workspace: { current_period_end: '2026-09-27T12:00:00.000Z' } }))

        expect(emails.sendRenewalReminderEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ amountLabel: undefined }))
    })

    it('leaves the final notice for the next sweep when Stripe cannot say whether the trial has a card', async () => {
        vi.mocked(stripe.customers.retrieve).mockRejectedValue(new Error('stripe down'))

        await expect(deliver(input('trial_ending_2h', { snapshot: { trialEndsAt: new Date(NOW.getTime() + HOUR) } }))).resolves.toEqual({ sent: false, reason: 'payment method unknown' })

        expect(emails.sendTrialFinalNoticeEmail).not.toHaveBeenCalled()
    })

    it('sends no final notice to a trial Stripe holds a card for', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: 'pm_1' } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)

        await expect(deliver(input('trial_ending_2h', { snapshot: { trialEndsAt: new Date(NOW.getTime() + HOUR) } }))).resolves.toEqual({ sent: false, reason: 'card on file' })

        expect(emails.sendTrialFinalNoticeEmail).not.toHaveBeenCalled()
    })

    it('sends the final notice to a trial without a card', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [{ default_payment_method: null }] } as never)

        await deliver(input('trial_ending_2h', { snapshot: { trialEndsAt: new Date(NOW.getTime() + HOUR) } }))

        expect(emails.sendTrialFinalNoticeEmail).toHaveBeenCalledWith(expect.anything(), expect.not.objectContaining({ hasCard: expect.anything() }))
        // Often a trial started on a phone: the link pays on the web without signing in first.
        expect(emails.sendTrialFinalNoticeEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ billingUrl: expect.stringMatching(/\/go\/[\w-]+\.[\w-]+$/) }))
    })

    it('reminds a trial with a card the day before, with the time and the amount of the first charge', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: 'pm_1' } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)
        vi.mocked(stripe.invoices.createPreview).mockResolvedValue({ amount_due: 2900, currency: 'usd' } as never)

        await deliver(input('trial_ending_3d', { snapshot: { trialEndsAt: new Date(NOW.getTime() + 20 * HOUR) } }))

        expect(emails.sendTrialEndingEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ hasCard: true, amountLabel: '$29', chargeLabel: expect.stringContaining('UTC') }))
    })

    it('tells a trial without a card what happens without one, and quotes no amount', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [{ default_payment_method: null }] } as never)

        await deliver(input('trial_ending_3d', { snapshot: { trialEndsAt: new Date(NOW.getTime() + 20 * HOUR) } }))

        expect(stripe.invoices.createPreview).not.toHaveBeenCalled()
        expect(emails.sendTrialEndingEmail).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ hasCard: false, amountLabel: undefined }))
    })

    it('tells a workspace a declined payment paused that everything is kept, and until when', async () => {
        await deliver(input('workspace_paused', { snapshot: { boxesArchivedAt: new Date(NOW.getTime() - HOUR), paymentFailedAt: new Date(NOW.getTime() - 3 * 24 * HOUR) } }))

        expect(emails.sendWorkspacePausedEmail).toHaveBeenCalledWith(
            { to: 'ada@example.com', unsubscribeUrl: null, locale: 'en', brand: RERUN_BRAND },
            expect.objectContaining({ workspaceName: 'Acme', keptUntilLabel: expect.any(String), billingUrl: expect.stringContaining('billing=1') }),
        )
    })

    it('gives a trial without a card the signed link that pays for its workspace on the web, the day before and at the end', async () => {
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)
        vi.mocked(stripe.subscriptions.list).mockResolvedValue({ data: [] } as never)

        await deliver(input('trial_ending_3d', { snapshot: { trialEndsAt: new Date(NOW.getTime() + 20 * HOUR) } }))
        await deliver(input('trial_ended', { snapshot: { trialEndsAt: new Date(NOW.getTime() - HOUR) } }))

        const linkOf = (call: unknown[]) => (call[1] as { billingUrl: string }).billingUrl
        expect(linkOf(vi.mocked(emails.sendTrialEndingEmail).mock.calls[0])).toMatch(/\/go\/[\w-]+\.[\w-]+$/)
        expect(linkOf(vi.mocked(emails.sendTrialEndedEmail).mock.calls[0])).toMatch(/\/go\//)
    })
})

