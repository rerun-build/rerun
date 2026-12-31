import type { SupabaseClient } from '@supabase/supabase-js'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Database } from '@/app/api/database.types'

const notifyWorkspace = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('./notify', () => ({ notifyWorkspace }))
vi.mock('./analytics', () => ({ reportWorkspaceEvent: async () => {} }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))

const { stripe } = await import('@/ee/lib/billing/stripe')
const { memoryDatabase } = await import('@/ee/test/memory-database')
const { sweepSubscriberTrials, trialStep } = await import('./trials')

const NOW = new Date('2026-10-14T12:00:00Z')
const DAYS_FROM_NOW = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString()

describe('trialStep', () => {
    it('reminds two days before the end, once', () => {
        expect(trialStep({ trial_ends_at: DAYS_FROM_NOW(1.5), trial_settled_at: null, trial_reminder_sent_at: null }, NOW)).toBe('remind')
        expect(trialStep({ trial_ends_at: DAYS_FROM_NOW(1.5), trial_settled_at: null, trial_reminder_sent_at: NOW.toISOString() }, NOW)).toBeNull()
        expect(trialStep({ trial_ends_at: DAYS_FROM_NOW(5), trial_settled_at: null, trial_reminder_sent_at: null }, NOW)).toBeNull()
    })

    it('converts once the trial is over, reminded or not, and never twice', () => {
        expect(trialStep({ trial_ends_at: DAYS_FROM_NOW(-0.1), trial_settled_at: null, trial_reminder_sent_at: null }, NOW)).toBe('convert')
        expect(trialStep({ trial_ends_at: DAYS_FROM_NOW(-1), trial_settled_at: NOW.toISOString(), trial_reminder_sent_at: null }, NOW)).toBeNull()
        expect(trialStep({ trial_ends_at: null, trial_settled_at: null, trial_reminder_sent_at: null }, NOW)).toBeNull()
    })
})

describe('the end of a free slot, when its charge fails', () => {
    const world = () => {
        const db = memoryDatabase({
            workspace_apps: [{ workspace_id: 7, app_slug: 'whatsapp', status: 'active', trial_ends_at: DAYS_FROM_NOW(-0.1), trial_settled_at: null, trial_reminder_sent_at: null }],
            workspaces: [{ id: 7, plan: 'base', stripe_subscription_id: 'sub_plan', stripe_addons_subscription_id: null }],
            app_connections: [{ id: 'connection', workspace_id: 7, app_slug: 'whatsapp', status: 'connected', label: '+33 6', created_at: DAYS_FROM_NOW(-7) }],
        })
        return { client: db.client as unknown as SupabaseClient<Database>, app: () => db.rows('workspace_apps')[0], connection: () => db.rows('app_connections')[0] }
    }
    const failsWith = (fields: Record<string, unknown>) => vi.mocked(stripe.subscriptions.update).mockRejectedValueOnce(Object.assign(new Error('No charge'), fields))

    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ id: 'sub_plan', status: 'active', items: { data: [{ id: 'si_plan', price: { id: 'price_plan', recurring: { interval: 'month' } }, quantity: 1 }] } } as never)
    })

    it.each([
        ['a declined card', { type: 'StripeCardError', code: 'card_declined' }],
        ['a bank that wants a confirmation', { type: 'StripeCardError', code: 'subscription_payment_intent_requires_action' }],
    ])('pauses the account on %s', async (_reason, fields) => {
        const { client, app, connection } = world()
        failsWith(fields)

        expect(await sweepSubscriberTrials(client, NOW)).toMatchObject({ declined: 1, failed: [] })
        expect(connection()).toMatchObject({ status: 'paused', pause_reason: 'trial_payment_failed' })
        expect(app().trial_settled_at).not.toBeNull()
        expect(notifyWorkspace).toHaveBeenCalledOnce()
    })

    it('tries again on the next tick when Stripe itself failed', async () => {
        const { client, app, connection } = world()
        failsWith({ type: 'StripeAPIError' })

        expect(await sweepSubscriberTrials(client, NOW)).toMatchObject({ declined: 0, failed: ['7: No charge'] })
        expect(connection()).toMatchObject({ status: 'connected' })
        expect(app().trial_settled_at).toBeNull()
        expect(notifyWorkspace).not.toHaveBeenCalled()
    })
})
