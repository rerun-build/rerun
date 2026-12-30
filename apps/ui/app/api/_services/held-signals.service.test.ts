import { beforeEach, describe, expect, it, vi } from 'vitest'

import { triggerKey } from '@/lib/triggers/trigger-key'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

const requestWorkspaceWake = vi.hoisted(() => vi.fn(async () => {}))
let db: FakeSupabase

vi.mock('@rerun/cloud/engines', () => ({ requestWorkspaceWake }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => db.client }))

const { answeredBeforeSleep, heldSignalSealer, holdWhileAsleep } = await import('./held-signals.service')
const { wakeIfAsleep } = await import('./workspace-sleep.service')

const signal = { kind: 'slack' as const, connectionId: 'c1', envelope: { event_id: 'Ev1' } as never }
const asleep = { workspaces: [{ id: 7, asleep_at: '2026-12-01T00:00:00Z' }], workspace_held_signals: [] as object[], workspace_archives: [] as object[] }

beforeEach(() => {
    vi.stubEnv('HELD_SIGNALS_KEY', 'held-signals-test-key')
    requestWorkspaceWake.mockClear()
    db = fakeSupabase(tableResolver(asleep))
})

describe('holdWhileAsleep', () => {
    it('leaves a workspace that is awake to its caller', async () => {
        db = fakeSupabase(tableResolver({ workspaces: [{ id: 7, asleep_at: null }] }))
        expect(await holdWhileAsleep(7, signal)).toBe(false)
        expect(await wakeIfAsleep(7)).toBe(false)
        expect(db.writes('workspace_held_signals')).toEqual([])
        expect(requestWorkspaceWake).not.toHaveBeenCalled()
    })

    it('keeps the signal sealed and wakes the workspace', async () => {
        expect(await holdWhileAsleep(7, signal)).toBe(true)
        const payload = db.writes('workspace_held_signals')[0].payload as { workspace_id: number; kind: string; sealed: string }
        expect(payload).toMatchObject({ workspace_id: 7, kind: 'slack' })
        expect(payload.sealed).not.toContain('Ev1')
        expect(JSON.parse(heldSignalSealer.open(payload.sealed))).toEqual(signal)
        expect(requestWorkspaceWake).toHaveBeenCalledWith(7)
    })

    it('keeps no more than a hundred, and says so rather than losing one in silence', async () => {
        db = fakeSupabase(tableResolver({ ...asleep, workspace_held_signals: Array.from({ length: 100 }, () => ({ workspace_id: 7 })) }))
        await expect(holdWhileAsleep(7, signal)).rejects.toThrow('already has 100')
        expect(db.writes('workspace_held_signals')).toEqual([])
        expect(requestWorkspaceWake).toHaveBeenCalledWith(7)
    })
})

describe('answeredBeforeSleep', () => {
    it('knows the addresses of the last time the workspace fell asleep, and no other', async () => {
        db = fakeSupabase(
            tableResolver({
                workspace_archives: [
                    { workspace_id: 7, created_at: '2026-10-01', trigger_keys: [triggerKey('nora', 'old', 't')] },
                    { workspace_id: 7, created_at: '2026-12-01', trigger_keys: [triggerKey('nora', 'new-lead', 'secret')] },
                    { workspace_id: 7, created_at: '2026-12-20', trigger_keys: null },
                ],
            }),
        )
        expect(await answeredBeforeSleep(7, 'nora', 'new-lead', 'secret')).toBe(true)
        expect(await answeredBeforeSleep(7, 'nora', 'new-lead', 'guess')).toBe(false)
        expect(await answeredBeforeSleep(7, 'nora', 'old', 't')).toBe(false)
        expect(await answeredBeforeSleep(8, 'nora', 'new-lead', 'secret')).toBe(false)
    })
})
