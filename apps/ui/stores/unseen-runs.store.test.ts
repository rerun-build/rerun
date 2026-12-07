import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
    rpc: vi.fn(),
    upserted: [] as { session_id: string; seen_at: string }[],
}))
vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        rpc: db.rpc,
        from: () => ({ upsert: () => ({ select: async () => ({ data: db.upserted, error: null }) }) }),
    }),
}))

import { useUnseenRunsStore } from './unseen-runs.store'

const INITIAL = useUnseenRunsStore.getState()
const run = (sessionId: string) => ({ session_id: sessionId, agent_id: 'scout', title: sessionId, source: 'schedule', slug: null, message: 'done', last_at: '2026-12-07T09:00:00Z', run_count: 1, automation_name: null })

async function hydrated() {
    useUnseenRunsStore.getState().hydrate(7, 'ada')
    await vi.advanceTimersByTimeAsync(0)
    db.rpc.mockClear()
}

beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-07T10:00:00Z') })
    useUnseenRunsStore.setState(INITIAL, true)
    db.rpc.mockReset().mockResolvedValue({ data: [run('session-1')], error: null })
    db.upserted = []
})
afterEach(() => {
    vi.useRealTimers()
})

describe('reading the unseen runs again', () => {
    it('reads once when the window is focused and its channel joins again at the same moment', async () => {
        await hydrated()
        await vi.advanceTimersByTimeAsync(60_000)
        useUnseenRunsStore.getState().refreshOnFocus()
        await vi.advanceTimersByTimeAsync(200)
        useUnseenRunsStore.getState().refreshSoon()
        await vi.advanceTimersByTimeAsync(1000)
        expect(db.rpc).toHaveBeenCalledTimes(1)
    })

    it('does not read for a window focused again right after a read', async () => {
        await hydrated()
        await vi.advanceTimersByTimeAsync(5000)
        useUnseenRunsStore.getState().refreshOnFocus()
        await vi.advanceTimersByTimeAsync(1000)
        expect(db.rpc).not.toHaveBeenCalled()
    })

    it('still reads when its channel joins again right after a read: what it missed is not in it', async () => {
        await hydrated()
        useUnseenRunsStore.getState().refreshSoon()
        await vi.advanceTimersByTimeAsync(1000)
        expect(db.rpc).toHaveBeenCalledTimes(1)
    })
})

describe('the echo of a read', () => {
    it('is known as its own while the write is in flight and once the server stamped it', async () => {
        await hydrated()
        db.upserted = [{ session_id: 'session-1', seen_at: '2026-12-07T10:00:01.123456+00:00' }]
        const written = useUnseenRunsStore.getState().markSeen(['session-1'])
        expect(useUnseenRunsStore.getState().recordedHere({ session_id: 'session-1', seen_at: '2026-12-07T10:00:01.123456+00:00' })).toBe(true)
        await written
        expect(useUnseenRunsStore.getState().recordedHere({ session_id: 'session-1', seen_at: '2026-12-07T10:00:01.123+00:00' })).toBe(true)
    })

    it('is not its own when the read was recorded elsewhere, or later on another device', async () => {
        await hydrated()
        expect(useUnseenRunsStore.getState().recordedHere({ session_id: 'session-1', seen_at: '2026-12-07T10:00:01Z' })).toBe(false)
        db.upserted = [{ session_id: 'session-1', seen_at: '2026-12-07T10:00:01Z' }]
        await useUnseenRunsStore.getState().markSeen(['session-1'])
        expect(useUnseenRunsStore.getState().recordedHere({ session_id: 'session-1', seen_at: '2026-12-07T11:30:00Z' })).toBe(false)
    })
})
