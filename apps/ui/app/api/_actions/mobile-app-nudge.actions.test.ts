import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ getAuthUser: vi.fn(), selectCount: vi.fn(), updateUserById: vi.fn() }))

vi.mock('@/supabase/session/getServerSession', () => ({ getAuthUser: mocks.getAuthUser }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectCount: mocks.selectCount }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn(() => ({ auth: { admin: { updateUserById: mocks.updateUserById } } })) }))

const { readMobileAppNudgeAction, snoozeMobileAppNudgeAction } = await import('./mobile-app-nudge.actions')

const ACCOUNT = { id: 'user-1', app_metadata: {} }

beforeEach(() => {
    vi.clearAllMocks()
    mocks.getAuthUser.mockResolvedValue(ACCOUNT)
    mocks.selectCount.mockResolvedValue({ data: 0, error: null })
    mocks.updateUserById.mockResolvedValue({ error: null })
})

describe('readMobileAppNudgeAction', () => {
    it('answers that the app was never used', async () => {
        await expect(readMobileAppNudgeAction()).resolves.toEqual({ usedApp: false, snoozedUntil: null })
        expect(mocks.selectCount).toHaveBeenCalledWith(expect.anything(), 'app_build_days', { user_id: ACCOUNT.id })
    })

    it('answers that the app was used once a day of it was counted', async () => {
        mocks.selectCount.mockResolvedValue({ data: 3, error: null })
        await expect(readMobileAppNudgeAction()).resolves.toMatchObject({ usedApp: true })
    })

    it('reads the snooze from the account', async () => {
        mocks.getAuthUser.mockResolvedValue({ ...ACCOUNT, app_metadata: { mobile_app_nudge_until: '2026-12-22T10:00:00.000Z' } })
        await expect(readMobileAppNudgeAction()).resolves.toEqual({ usedApp: false, snoozedUntil: '2026-12-22T10:00:00.000Z' })
    })

    it('offers nothing to an anonymous visitor', async () => {
        mocks.getAuthUser.mockResolvedValue({ id: 'anon', is_anonymous: true })
        await expect(readMobileAppNudgeAction()).resolves.toBeNull()
        expect(mocks.selectCount).not.toHaveBeenCalled()
    })
})

describe('snoozeMobileAppNudgeAction', () => {
    it('keeps the snooze on the account', async () => {
        await snoozeMobileAppNudgeAction()
        expect(mocks.updateUserById).toHaveBeenCalledWith(ACCOUNT.id, { app_metadata: { mobile_app_nudge_until: expect.any(String) } })
    })

    it('writes nothing for an anonymous visitor', async () => {
        mocks.getAuthUser.mockResolvedValue({ id: 'anon', is_anonymous: true })
        await snoozeMobileAppNudgeAction()
        expect(mocks.updateUserById).not.toHaveBeenCalled()
    })
})
