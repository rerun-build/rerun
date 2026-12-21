import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveWorkspaceOwner } from '@/app/api/_services/workspace-owner.service'
import { loadMoreTimeFacts, type MoreTimeFacts } from '@/ee/lib/billing/more-time'
import { stripe } from '@/ee/lib/billing/stripe'
import { fakeSupabase, type SupabaseCall } from '@/test/supabase-fake'
import { withServiceRole } from '@/test/service-role'
import { claimMoreTime, readMoreTimeOffer } from './more-time.service'
import { extendTrial } from './plan-change'
import { subscriptionHasPaymentMethod } from './subscription'

vi.mock('server-only', () => ({}))
vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@rerun/analytics/server', () => ({ captureServer: vi.fn(async () => undefined), deterministicUuid: (seed: string) => `uuid:${seed}` }))
vi.mock('@/ee/lib/billing/stripe', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/stripe')>()), stripe: (await import('@/ee/test/stripe-fake')).fakeStripe() }))
vi.mock('@/app/api/_services/workspace-owner.service', () => ({ resolveWorkspaceOwner: vi.fn() }))
vi.mock('@/ee/lib/billing/more-time', async importOriginal => ({ ...(await importOriginal<typeof import('@/ee/lib/billing/more-time')>()), loadMoreTimeFacts: vi.fn() }))
vi.mock('./plan-change', () => ({ extendTrial: vi.fn() }))
vi.mock('./subscription', () => ({ subscriptionHasPaymentMethod: vi.fn() }))

const HOUR = 60 * 60_000
const DAY = 24 * HOUR
const NOW = new Date('2026-12-15T12:00:00.000Z')
const STARTED = new Date(NOW.getTime() - 4 * DAY - 18 * HOUR)
const ENDS = new Date(NOW.getTime() + 6 * HOUR)

const OFFERED: MoreTimeFacts = { trialing: true, startedAt: STARTED, endsAt: ENDS, cancelling: false, hasCard: true, claimedAt: null, coworkerLaunched: true, activeDays: new Set(['2026-12-10', '2026-12-11', '2026-12-12']) }

const isClaim = (calls: readonly SupabaseCall[]) => calls.some(call => call.method === 'update' && (call.args[0] as { trial_more_time_at?: string | null }).trial_more_time_at)

function world({ alreadyClaimed = false, billingProvider = 'stripe' } = {}) {
    return withServiceRole(
        fakeSupabase((table, calls) => {
            if (table !== 'workspaces') return undefined
            if (isClaim(calls)) return { data: alreadyClaimed ? [] : [{ id: 42 }] }
            if (calls.some(call => call.method === 'update')) return { data: null }
            return { data: { stripe_subscription_id: 'sub_1', trial_more_time_at: null, billing_provider: billingProvider } }
        }),
    )
}

describe('the offer of three more days', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveWorkspaceOwner).mockResolvedValue({ userId: 'owner', email: 'ada@example.com' })
        vi.mocked(loadMoreTimeFacts).mockResolvedValue(OFFERED)
        vi.mocked(stripe.subscriptions.retrieve).mockResolvedValue({ id: 'sub_1' } as never)
        vi.mocked(subscriptionHasPaymentMethod).mockResolvedValue(true)
        vi.mocked(extendTrial).mockResolvedValue(true)
    })

    it('is never offered on a trial the store runs, nor claimed there', async () => {
        world({ billingProvider: 'apple' })
        expect(await readMoreTimeOffer(42, 'owner', NOW)).toEqual({ offered: false })
        await expect(claimMoreTime(42, 'owner', NOW)).rejects.toThrow()
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('is offered to the owner only', async () => {
        world()
        expect(await readMoreTimeOffer(42, 'owner', NOW)).toEqual({ offered: true, days: 3, endsAt: ENDS.toISOString(), tier: 'regular' })
        expect(await readMoreTimeOffer(42, 'teammate', NOW)).toEqual({ offered: false })
    })

    it('says whom it speaks to: someone who came back only once or twice gets the light words', async () => {
        world()
        vi.mocked(loadMoreTimeFacts).mockResolvedValueOnce({ ...OFFERED, activeDays: new Set(['2026-12-10']) })
        expect(await readMoreTimeOffer(42, 'owner', NOW)).toMatchObject({ offered: true, tier: 'light' })
    })

    it('claims the offer on the workspace, then moves the end of the trial on Stripe', async () => {
        const db = world()
        await expect(claimMoreTime(42, 'owner', NOW)).resolves.toEqual({ endsAt: new Date(ENDS.getTime() + 3 * DAY).toISOString() })
        expect(extendTrial).toHaveBeenCalledWith(42, 'sub_1', 3, 'trial-more-time-ws-42')
        expect(db.writes('workspaces')).toEqual([expect.objectContaining({ method: 'update', payload: { trial_more_time_at: NOW.toISOString() } })])
    })

    it('adds the days once when two clicks race', async () => {
        world({ alreadyClaimed: true })
        await expect(claimMoreTime(42, 'owner', NOW)).rejects.toMatchObject({ code: 'offerUnavailable' })
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('refuses a trial whose card is gone on Stripe', async () => {
        world()
        vi.mocked(subscriptionHasPaymentMethod).mockResolvedValue(false)
        await expect(claimMoreTime(42, 'owner', NOW)).rejects.toMatchObject({ code: 'offerUnavailable' })
        expect(extendTrial).not.toHaveBeenCalled()
    })

    it('gives the claim back when Stripe does not move the trial', async () => {
        const db = world()
        vi.mocked(extendTrial).mockRejectedValue(new Error('stripe down'))
        await expect(claimMoreTime(42, 'owner', NOW)).rejects.toThrow('stripe down')
        expect(db.writes('workspaces').map(write => write.payload)).toEqual([{ trial_more_time_at: NOW.toISOString() }, { trial_more_time_at: null }])
    })

    it('refuses once the offer no longer applies', async () => {
        world()
        vi.mocked(loadMoreTimeFacts).mockResolvedValue({ ...OFFERED, claimedAt: new Date() })
        await expect(claimMoreTime(42, 'owner', NOW)).rejects.toMatchObject({ code: 'offerUnavailable' })
    })
})
