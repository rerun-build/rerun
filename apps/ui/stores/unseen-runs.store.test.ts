// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
    rpc: vi.fn(),
    upserted: [] as { session_id: string; seen_at: string }[],
    // What `session_reads` holds: the conversations marked unread, and what a write of a mark answers.
    marks: [] as unknown[],
    readMarks: vi.fn(),
    written: vi.fn(),
    markAnswer: { data: null, error: null } as { data: unknown[] | null; error: { message: string } | null },
}))
vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        rpc: db.rpc,
        from: () => ({
            upsert: (row: object) => {
                db.written(row)
                return { select: async () => ('marked_unread_at' in row ? db.markAnswer : { data: db.upserted, error: null }) }
            },
        }),
    }),
}))

vi.mock('@/supabase/supabase-helpers', () => ({ selectManyWithJoins: db.readMarks }))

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
    db.marks = []
    db.readMarks.mockReset().mockImplementation(async () => ({ data: db.marks, error: null }))
    db.written.mockClear()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})
afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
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

// RER-1913
describe('a conversation marked unread', () => {
    const store = () => useUnseenRunsStore.getState()
    const row = (sessionId: string, at = '2026-12-07T10:00:05Z') => ({ session_id: sessionId, marked_unread_at: at, session: { agent_id: 'scout', title: sessionId, archived_at: null } })
    const markedIds = () => store().marked?.map(mark => mark.session_id)
    const markOk = async (sessionId: string) => {
        db.markAnswer = { data: [row(sessionId)], error: null }
        db.marks = [row(sessionId)]
        return store().markUnread(sessionId)
    }

    beforeEach(() => {
        db.rpc.mockResolvedValue({ data: [], error: null })
    })

    it('is held without any run, and leaves the runs of the inbox alone', async () => {
        await hydrated()
        expect(await markOk('session-9')).toBe(true)
        expect(markedIds()).toEqual(['session-9'])
        expect(store().runs).toEqual([])
    })

    it('keeps its mark while on screen, whatever is read again or finishes in it, until it is opened again', async () => {
        const leave = store().view('session-9')
        await hydrated()
        await markOk('session-9')
        db.written.mockClear()

        db.rpc.mockResolvedValue({ data: [run('session-9')], error: null })
        await store().refresh()
        expect(markedIds()).toEqual(['session-9'])
        expect(db.written).not.toHaveBeenCalled()

        leave()
        db.upserted = [{ session_id: 'session-9', seen_at: '2026-12-07T10:01:00Z' }]
        store().view('session-9')
        expect(markedIds()).toEqual([])
        expect(db.written).toHaveBeenCalledWith([{ session_id: 'session-9', user_id: 'ada' }])
    })

    it('is read by the page that opens on it, and survives one that opens on another conversation', async () => {
        db.marks = [row('session-8'), row('session-9')]
        db.upserted = [{ session_id: 'session-9', seen_at: '2026-12-07T10:01:00Z' }]
        store().view('session-9')
        await hydrated()
        expect(markedIds()).toEqual(['session-8'])
        expect(db.written).toHaveBeenCalledExactlyOnceWith([{ session_id: 'session-9', user_id: 'ada' }])
    })

    it('does not come back from a list read before it was opened', async () => {
        db.marks = [row('session-9')]
        await hydrated()
        db.upserted = [{ session_id: 'session-9', seen_at: '2026-12-07T10:01:00Z' }]
        await store().markSeen(['session-9'])
        await store().refresh()
        expect(markedIds()).toEqual([])
    })

    it('is not lost to a list whose read started before it', async () => {
        await hydrated()
        let answer = (_: unknown) => {}
        db.readMarks.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))
        const reading = store().refresh()
        await markOk('session-9')
        answer({ data: [], error: null })
        await reading
        expect(markedIds()).toEqual(['session-9'])
    })

    it('says when it could not be recorded, and marks nothing', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        await hydrated()
        db.markAnswer = { data: null, error: { message: 'offline' } }
        expect(await store().markUnread('session-9')).toBe(false)
        expect(markedIds()).toEqual([])
    })

    it('keeps the marks it had when reading them fails, and still reads the runs', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        db.marks = [row('session-9')]
        await hydrated()
        db.readMarks.mockResolvedValue({ data: null, error: { message: 'offline' } })
        db.rpc.mockResolvedValue({ data: [run('session-1')], error: null })
        await store().refresh()
        expect(markedIds()).toEqual(['session-9'])
        expect(store().runs).toHaveLength(1)
    })
})
