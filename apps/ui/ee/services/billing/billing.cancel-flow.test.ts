// Must stay the first import: it registers the mocks the modules imported below are bound to.
import { m, WORKSPACE_ID, useDb, sub, resetBillingMocks } from './billing.harness'
import type Stripe from 'stripe'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { stripe } from '@/ee/lib/billing/stripe'
import { addMonthsOnDay } from '@/ee/lib/billing/cancel-flow'
import { cancelSubscription, claimRetentionOffer, getCancelFlowState, requestRenewalReminder, resumePausedSubscription, resumeSubscription } from '@/ee/services/billing'

beforeEach(resetBillingMocks)

describe('the cancel flow', () => {
    const DAY_S = 86_400
    const nowS = () => Math.floor(Date.now() / 1000)
    const paidRow = { stripe_subscription_id: 'sub_1', subscription_status: 'active' }

    function paying(fields: Record<string, unknown> = {}) {
        const end = nowS() + 27 * DAY_S
        const subscription = sub({ default_payment_method: 'pm_1', items: [{ price: 'price_base', quantity: 1, end }], ...fields }) as unknown as { items: { data: Record<string, unknown>[] } }
        subscription.items.data[0].current_period_start = end - 30 * DAY_S
        subscription.items.data[0].price = { id: 'price_base', currency: 'usd', unit_amount: 2900, product: 'prod_base' }
        return subscription as unknown as Stripe.Subscription
    }

    describe('getCancelFlowState', () => {
        it('quotes the share of the month already paid, the reminder and a pause of one or two months', async () => {
            useDb({ row: paidRow })
            const subscription = paying()
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscription as never)

            const state = await getCancelFlowState()

            const end = new Date((subscription.items.data[0] as unknown as { current_period_end: number }).current_period_end * 1000)
            const monthsLater = (months: number) => addMonthsOnDay(end, months).toISOString()
            expect(state.phase).toBe('paid')
            expect(state.paidLeftCents).toBe(2610)
            expect(Date.parse(state.endsAt) - Date.parse(state.reminderAt ?? '')).toBe(7 * DAY_S * 1000)
            expect(state.renewsAt).toBe(state.endsAt)
            expect(state.offer).toEqual({ kind: 'pause', startsAt: end.toISOString(), options: [{ months: 1, endsAt: monthsLater(1) }, { months: 2, endsAt: monthsLater(2) }] })
        })

        it('offers no pause to a yearly plan, nor to one already paused', async () => {
            useDb({ row: paidRow })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying({ pause_collection: { behavior: 'void', resumes_at: nowS() + 60 * DAY_S } }) as never)
            expect((await getCancelFlowState()).offer).toBeNull()

            const yearly = paying() as unknown as { items: { data: { price: Record<string, unknown> }[] } }
            yearly.items.data[0].price.recurring = { interval: 'year' }
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(yearly as never)
            expect((await getCancelFlowState()).offer).toBeNull()
        })

        it('offers five more days to a trial with a card, and no reminder in its last day', async () => {
            useDb({ row: { ...paidRow, subscription_status: 'trialing' } })
            const trialEnd = nowS() + 12 * 3600
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ status: 'trialing', trial_start: trialEnd - 5 * DAY_S, trial_end: trialEnd }) as never)

            const state = await getCancelFlowState()

            expect(state).toMatchObject({ phase: 'trial', reminderAt: null, paidLeftCents: 0, offer: { kind: 'trial_days', days: 5, endsAt: new Date((trialEnd + 5 * DAY_S) * 1000).toISOString() } })
        })

        it('offers only the days that still fit under the ceiling of every extension, and none past it', async () => {
            useDb({ row: { ...paidRow, subscription_status: 'trialing' } })
            const trialEnd = nowS() + 12 * 3600
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying({ status: 'trialing', trial_start: trialEnd - 8 * DAY_S, trial_end: trialEnd }) as never)
            expect((await getCancelFlowState()).offer).toMatchObject({ kind: 'trial_days', days: 2 })

            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying({ status: 'trialing', trial_start: trialEnd - 10 * DAY_S, trial_end: trialEnd }) as never)
            expect((await getCancelFlowState()).offer).toBeNull()
        })

        it('makes no offer to a workspace that already had one', async () => {
            useDb({ row: paidRow })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ metadata: { workspace_id: String(WORKSPACE_ID), retention_offer_claimed_at: '2026-09-01T00:00:00Z' } }) as never)

            await expect(getCancelFlowState()).resolves.toMatchObject({ offer: null })
        })

        it('refuses a trial without a card, which ends on its own', async () => {
            useDb({ row: { ...paidRow, subscription_status: 'trialing' } })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ status: 'trialing', default_payment_method: null, trial_end: nowS() + DAY_S }) as never)
            vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: null } } as never)

            await expect(getCancelFlowState()).rejects.toThrow(/ends on its own/)
        })
    })

    it('cancels at the end of the period with the reason in cancellation_details', async () => {
        useDb({ row: paidRow })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying() as never)

        await cancelSubscription({ reason: 'too_expensive', comeback: 'maybe', comment: 'Too much for one coworker', check: 'genuine' })

        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', {
            cancel_at_period_end: true,
            cancellation_details: { feedback: 'too_expensive', comment: 'Too much for one coworker' },
            metadata: { cancel_comeback: 'maybe', cancel_reason_check: 'genuine' },
        })
    })

    it('resumes a cancelled subscription, and leaves a running one alone', async () => {
        useDb({ row: paidRow })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying({ cancel_at_period_end: true }) as never)
        await resumeSubscription()
        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { cancel_at_period_end: false })

        vi.mocked(stripe.subscriptions.update).mockClear()
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying() as never)
        await resumeSubscription()
        expect(stripe.subscriptions.update).not.toHaveBeenCalled()
    })

    it('ends the plan at once when it is left during its pause, and tells the dialog so', async () => {
        useDb({ row: paidRow })
        const startsAt = new Date((nowS() - 3 * DAY_S) * 1000).toISOString()
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ pause_collection: { behavior: 'void', resumes_at: nowS() + 27 * DAY_S }, metadata: { pause_starts_at: startsAt } }) as never)

        expect(await getCancelFlowState()).toMatchObject({ paused: true, paidLeftCents: 0, offer: null })
        await cancelSubscription({ reason: 'unused', comeback: 'not_coming_back', comment: 'We stopped the project', check: 'genuine' })

        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { metadata: { cancel_comeback: 'not_coming_back', cancel_reason_check: 'genuine' } })
        expect(stripe.subscriptions.cancel).toHaveBeenCalledWith('sub_1', { invoice_now: false, prorate: false, cancellation_details: { feedback: 'unused', comment: 'We stopped the project' } }, { idempotencyKey: 'cancel-paused:sub_1' })
    })

    it('lets the period already paid run when the pause it is left in has not started', async () => {
        useDb({ row: paidRow })
        const startsAt = new Date((nowS() + 20 * DAY_S) * 1000).toISOString()
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ pause_collection: { behavior: 'void', resumes_at: nowS() + 50 * DAY_S }, metadata: { pause_starts_at: startsAt } }) as never)

        expect(await getCancelFlowState()).toMatchObject({ paused: false })
        await cancelSubscription({ reason: 'unused', comeback: 'not_coming_back', comment: 'We stopped the project', check: 'genuine' })

        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', expect.objectContaining({ cancel_at_period_end: true }))
        expect(stripe.subscriptions.cancel).not.toHaveBeenCalled()
    })

    describe('claimRetentionOffer', () => {
        it('pauses from the end of the period paid, voiding the invoices until billing resumes, and stamps the claim', async () => {
            const db = useDb({ row: paidRow })
            const subscription = paying()
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscription as never)

            await expect(claimRetentionOffer(2)).resolves.toBe('pause')

            const end = new Date((subscription.items.data[0] as unknown as { current_period_end: number }).current_period_end * 1000)
            // Lifted an hour before the renewal it ends on, so that renewal is billed.
            const resumes = new Date(addMonthsOnDay(end, 2).getTime() - 60 * 60_000)
            const [id, params, options] = vi.mocked(stripe.subscriptions.update).mock.calls[0]
            expect(id).toBe('sub_1')
            expect(params).toEqual({ pause_collection: { behavior: 'void', resumes_at: Math.floor(resumes.getTime() / 1000) }, metadata: { retention_offer_claimed_at: expect.any(String), pause_starts_at: end.toISOString() } })
            expect(options).toEqual({ idempotencyKey: 'retention-offer:sub_1' })
            expect(stripe.coupons.create).not.toHaveBeenCalled()
            expect(db.updates()).toEqual([{ pause_starts_at: end.toISOString(), pause_ends_at: resumes.toISOString() }])
        })

        it('refuses a pause of a length it does not offer', async () => {
            useDb({ row: paidRow })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying() as never)

            await expect(claimRetentionOffer()).rejects.toThrow(/no longer available/)
            await expect(claimRetentionOffer(3 as never)).rejects.toThrow(/no longer available/)
            expect(stripe.subscriptions.update).not.toHaveBeenCalled()
        })

        it('gives a trial its days by moving the end of the trial and stamping the claim in one update', async () => {
            useDb({ row: { ...paidRow, subscription_status: 'trialing' } })
            const trialEnd = nowS() + 2 * DAY_S
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ status: 'trialing', trial_start: trialEnd - 5 * DAY_S, trial_end: trialEnd }) as never)

            await expect(claimRetentionOffer()).resolves.toBe('trial_days')

            expect(stripe.coupons.create).not.toHaveBeenCalled()
            const [id, params, options] = vi.mocked(stripe.subscriptions.update).mock.calls[0]
            expect(id).toBe('sub_1')
            expect(params).toEqual({ trial_end: trialEnd + 5 * DAY_S, proration_behavior: 'none', metadata: { retention_offer_claimed_at: expect.any(String) } })
            expect(options).toEqual({ idempotencyKey: 'retention-offer:sub_1' })
        })

        it('refuses a second claim', async () => {
            useDb({ row: paidRow })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(paying({ metadata: { retention_offer_claimed_at: '2026-09-01T00:00:00Z' } }) as never)
            await expect(claimRetentionOffer(1)).rejects.toThrow(/no longer available/)

            expect(stripe.subscriptions.update).not.toHaveBeenCalled()
        })
    })

    describe('resumePausedSubscription', () => {
        it('lifts a pause that has not started yet: the period already paid runs on', async () => {
            const db = useDb({ row: paidRow })
            const startsAt = new Date((nowS() + 20 * DAY_S) * 1000).toISOString()
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ pause_collection: { behavior: 'void', resumes_at: nowS() + 50 * DAY_S }, metadata: { pause_starts_at: startsAt } }) as never)

            await resumePausedSubscription()

            expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { pause_collection: '', metadata: { pause_starts_at: '' } }, { idempotencyKey: `resume-pause:sub_1:${startsAt}` })
            expect(db.updates()).toEqual([{ pause_starts_at: null, pause_ends_at: null }])
        })

        it('bills a new month from today when the pause had started', async () => {
            useDb({ row: paidRow })
            const startsAt = new Date((nowS() - 3 * DAY_S) * 1000).toISOString()
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying({ pause_collection: { behavior: 'void', resumes_at: nowS() + 27 * DAY_S }, metadata: { pause_starts_at: startsAt } }) as never)

            await resumePausedSubscription()

            // One key for the pause it lifts: a second click at the same moment starts no second month.
            expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', { pause_collection: '', metadata: { pause_starts_at: '' }, billing_cycle_anchor: 'now', proration_behavior: 'none' }, { idempotencyKey: `resume-pause:sub_1:${startsAt}` })
        })

        it('leaves a subscription that is not paused alone', async () => {
            const db = useDb({ row: paidRow })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(paying() as never)

            await resumePausedSubscription()

            expect(stripe.subscriptions.update).not.toHaveBeenCalled()
            expect(db.updates()).toEqual([])
        })
    })

    describe('requestRenewalReminder', () => {
        it('stores the reminder a week before the renewal, for the person who asked', async () => {
            const db = useDb({ row: paidRow })
            m.getServerSession.mockResolvedValue({ user: { id: 'user-1', workspace_id: WORKSPACE_ID } })
            const subscription = paying()
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(subscription as never)

            const at = await requestRenewalReminder()

            const end = (subscription.items.data[0] as unknown as { current_period_end: number }).current_period_end
            expect(Date.parse(at)).toBe((end - 7 * DAY_S) * 1000)
            expect(db.updates()).toEqual([{ renewal_reminder_at: at, renewal_reminder_user_id: 'user-1' }])
        })

        // RER-1482: the renewals a partner's offer covers cost nothing, the reminder warns of the first one billed.
        it('aims at the end of a partner offer, while the access still ends with the period', async () => {
            const db = useDb({ row: paidRow })
            m.getServerSession.mockResolvedValue({ user: { id: 'user-1', workspace_id: WORKSPACE_ID } })
            const offerEnds = nowS() + 85 * DAY_S
            const offered = paying({
                metadata: { kind: 'partner_offer', partner: 'joinsecret', plan: 'base', workspace_id: String(WORKSPACE_ID) },
                discounts: [{ id: 'di_1', end: offerEnds, source: { coupon: { id: 'rerun_partner_joinsecret_3_months_2900' } } }],
            })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(offered as never)

            const state = await getCancelFlowState()
            const at = await requestRenewalReminder()

            const periodEnd = (offered.items.data[0] as unknown as { current_period_end: number }).current_period_end
            expect(state.endsAt).toBe(new Date(periodEnd * 1000).toISOString())
            expect(state.renewsAt).toBe(new Date(offerEnds * 1000).toISOString())
            expect(Date.parse(at)).toBe((offerEnds - 7 * DAY_S) * 1000)
            expect(state.reminderAt).toBe(at)
            expect(db.updates()).toEqual([{ renewal_reminder_at: at, renewal_reminder_user_id: 'user-1' }])
            expect(stripe.subscriptions.retrieve).toHaveBeenCalledWith('sub_1', { expand: ['discounts.source.coupon'] })
        })

        it('aims at the end of the year once an offer plan switched to yearly: what is left of the offer covers no renewal', async () => {
            useDb({ row: paidRow })
            m.getServerSession.mockResolvedValue({ user: { id: 'user-1', workspace_id: WORKSPACE_ID } })
            const offered = paying({
                metadata: { kind: 'partner_offer', partner: 'joinsecret', plan: 'base', workspace_id: String(WORKSPACE_ID) },
                discounts: [{ id: 'di_1', end: nowS() + 85 * DAY_S, source: { coupon: { id: 'rerun_partner_joinsecret_3_months_2900' } } }],
            }) as unknown as { items: { data: { price: Record<string, unknown>; current_period_end: number }[] } }
            offered.items.data[0].price.recurring = { interval: 'year' }
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(offered as never)

            const state = await getCancelFlowState()
            const at = await requestRenewalReminder()

            expect(state.renewsAt).toBe(state.endsAt)
            expect(Date.parse(at)).toBe((offered.items.data[0].current_period_end - 7 * DAY_S) * 1000)
        })

        it('refuses a renewal too close to remind about', async () => {
            useDb({ row: paidRow })
            m.getServerSession.mockResolvedValue({ user: { id: 'user-1', workspace_id: WORKSPACE_ID } })
            vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue(sub({ default_payment_method: 'pm_1', items: [{ price: 'price_base', quantity: 1, end: nowS() + 3 * DAY_S }] }) as never)

            await expect(requestRenewalReminder()).rejects.toThrow(/too soon/)
        })
    })
})

describe('cancelSubscription with a waiting switch', () => {
    it('releases the schedule before setting the cancellation', async () => {
        useDb({ row: { stripe_subscription_id: 'sub_1', subscription_status: 'active' } })
        const scheduled = sub({ schedule: 'sub_sched_1', items: [{ price: 'price_base_yearly', quantity: 1 }] })
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValueOnce(scheduled as never).mockResolvedValue({ ...scheduled, schedule: null } as never)
        vi.mocked(stripe.customers.retrieve).mockResolvedValue({ invoice_settings: { default_payment_method: 'pm_1' } } as never)

        await cancelSubscription({ reason: 'too_expensive', comeback: 'maybe', comment: 'Too much for one coworker', check: 'genuine' })
        expect(stripe.subscriptionSchedules.release).toHaveBeenCalledWith('sub_sched_1')
        expect(stripe.subscriptions.update).toHaveBeenCalledWith('sub_1', expect.objectContaining({ cancel_at_period_end: true }))
    })
})
