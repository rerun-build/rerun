import { mobileApi } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { callRoute, expectContract } from '@/test/mobile-contract'

const readCheckinPoints = vi.fn()
vi.mock('@/lib/foreman/checkin-thread', () => ({ readCheckinPoints: (...args: unknown[]) => readCheckinPoints(...args) }))
vi.mock('@/app/api/_auth/ownership', async importOriginal => ({
    ...(await importOriginal<typeof import('@/app/api/_auth/ownership')>()),
    requireWorkspaceContext: async () => ({ userId: 'user-1', authUser: { id: 'user-1' }, workspace: { id: 7 }, supabase: {} }),
}))

const { GET } = await import('./route')
const read = () => callRoute(GET, mobileApi.getCheckinPoints, { params: { id: 'thread-1' } })

describe('/api/v1/foreman/conversations/:id/points', () => {
    beforeEach(() => readCheckinPoints.mockReset())

    it('hands the app the points of the caller’s check-in thread', async () => {
        readCheckinPoints.mockResolvedValue(['Three nights in a row', 'Its Stripe sign-in expired'])
        expect(await expectContract(mobileApi.getCheckinPoints, await read())).toEqual({ points: ['Three nights in a row', 'Its Stripe sign-in expired'] })
        expect(readCheckinPoints).toHaveBeenCalledWith(expect.objectContaining({ userId: 'user-1' }), 'thread-1')
    })

    it('has none for a thread that carries no points', async () => {
        readCheckinPoints.mockResolvedValue([])
        expect(await expectContract(mobileApi.getCheckinPoints, await read())).toEqual({ points: [] })
    })
})
