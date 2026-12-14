import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, failNext: false }))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))

const { recordActiveDay } = await import('./active-days.service')

const MEMBERS = [
    { user_id: 'user-ada', workspace_id: 7, organization_staff: false },
    { user_id: 'user-grace', workspace_id: 7, organization_staff: false },
    { user_id: 'user-grace', workspace_id: 8, organization_staff: false },
    { user_id: 'user-staff', workspace_id: 7, organization_staff: true },
]
const MORNING = new Date('2026-12-14T07:00:00.000Z')

describe('recordActiveDay', () => {
    beforeEach(() => {
        const tables = tableResolver({ workspace_members: MEMBERS })
        state.db = fakeSupabase((table, calls) => (state.failNext && table === 'user_active_days' ? ((state.failNext = false), { error: { message: 'connection terminated' } }) : tables(table, calls)))
    })

    it('counts a member on the workspace of the tab, once that day', async () => {
        await recordActiveDay('user-ada', 7, MORNING)
        await recordActiveDay('user-ada', 7, new Date('2026-12-14T22:00:00.000Z'))
        expect(state.db?.writes('user_active_days')).toEqual([{ method: 'upsert', payload: { user_id: 'user-ada', workspace_id: 7, day: '2026-12-14' }, filters: [] }])
    })

    it('counts again on another day and another workspace', async () => {
        await recordActiveDay('user-grace', 7, MORNING)
        await recordActiveDay('user-grace', 8, MORNING)
        await recordActiveDay('user-grace', 7, new Date('2026-12-15T07:00:00.000Z'))
        expect(state.db?.writes('user_active_days').map(write => write.payload)).toHaveLength(3)
    })

    it('counts nothing on a workspace the person is not a member of, nor for the staff of its organization', async () => {
        await recordActiveDay('user-ada', 8, MORNING)
        await recordActiveDay('user-staff', 7, MORNING)
        expect(state.db?.writes('user_active_days')).toEqual([])
    })

    it('tries again on the next beat when a write failed', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        state.failNext = true
        await recordActiveDay('user-ada', 7, new Date('2026-12-16T07:00:00.000Z'))
        expect(warn).toHaveBeenCalledWith('[presence] could not count the active day', expect.any(Error))
        await recordActiveDay('user-ada', 7, new Date('2026-12-16T07:00:30.000Z'))
        expect(state.db?.writes('user_active_days')).toHaveLength(2)
    })

    it('never throws into the heartbeat, even without a database', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        state.db = null
        await expect(recordActiveDay('user-alan', 7, MORNING)).resolves.toBeUndefined()
    })
})
