// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entry } from './entries'
import { usePlanner } from './usePlanner'

const mocks = vi.hoisted(() => ({ selectAll: vi.fn(), subscribe: vi.fn(), match: vi.fn(), insert: vi.fn() }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectAll: mocks.selectAll }))
vi.mock('@/supabase/useRealtimeSubscription', () => ({ useRealtimeSubscription: mocks.subscribe }))
vi.mock('@/supabase/client', () => ({
    createClient: () => ({
        from: () => ({
            insert: mocks.insert,
            update: () => ({ match: mocks.match }),
            delete: () => ({ match: mocks.match }),
        }),
    }),
}))

const entry: Entry = { id: 'n1', assignee_id: null, workspace_id: 4, kind: 'note', title: 'Meeting', body: '', day: null, done: false, updated_at: '2026-12-14T10:00:00Z' }
let current: ReturnType<typeof usePlanner>
let root: Root

function Probe() {
    const planner = usePlanner(4)
    useEffect(() => {
        current = planner
    }, [planner])
    return null
}

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    mocks.selectAll.mockResolvedValue({ data: [entry], error: null })
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(Probe)))
})

afterEach(() => act(() => root.unmount()))

describe('planner sync', () => {
    it('opens the exact note that was saved even when two notes share a title', async () => {
        mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: { ...entry, id: 'n2', body: '## Review' }, error: null }) }) })
        const fields = { title: entry.title, body: '## Review', assignee_id: null, day: null, done: false }
        await act(async () => {
            expect(await current.commit({ action: 'create', kind: 'note', fields })).toBe('n2')
        })
        expect(mocks.selectAll).toHaveBeenCalledTimes(1)
        expect(current.read.data?.[0].id).toBe('n2')
        expect(mocks.insert).toHaveBeenCalledWith({ workspace_id: 4, kind: 'note', ...fields })
    })

    it('limits reads and incoming changes to this workspace and reconciles by id', () => {
        expect(mocks.selectAll).toHaveBeenCalledWith(expect.anything(), 'planner_entries', expect.any(Array), { workspace_id: 4 }, { column: 'id' })
        const [table, subscription] = mocks.subscribe.mock.lastCall!
        expect(table).toBe('planner_entries')
        expect(subscription.filter).toEqual({ column: 'workspace_id', value: 4 })
        const revised = { ...entry, body: 'New agenda', updated_at: '2026-12-14T10:01:00Z' }
        act(() => {
            subscription.onInsert({ ...entry, workspace_id: 5, id: 'other' })
            subscription.onUpdate(revised)
            subscription.onUpdate(entry)
            subscription.onDelete({ id: 'other' })
        })
        expect(current.read.data).toEqual([revised])
        act(() => subscription.onDelete({ id: entry.id }))
        expect(current.read.data).toEqual([])
        expect(mocks.selectAll).toHaveBeenCalledTimes(1)
    })

    it('reflects an assignment in both views without reloading all the documents', async () => {
        const task = { ...entry, id: 'task', kind: 'task' as const }
        const saved = { ...task, assignee_id: 'member', updated_at: '2026-12-14T10:03:00Z' }
        act(() => mocks.subscribe.mock.lastCall![1].onInsert(task))
        mocks.match.mockReturnValue({ select: () => ({ maybeSingle: async () => ({ data: saved, error: null }) }) })
        await act(async () => {
            await current.commit({ action: 'update', entry: task, fields: { assignee_id: 'member' } })
        })
        expect(current.read.data).toEqual([saved, entry])
        expect(mocks.selectAll).toHaveBeenCalledTimes(1)
    })

    it('reports an assignee who left while the editor was open', async () => {
        const fields = { title: 'Review', body: '', assignee_id: 'gone', day: null, done: false }
        mocks.insert.mockReturnValue({ select: () => ({ single: async () => ({ data: null, error: { code: '23503' } }) }) })
        await act(async () => {
            expect(await current.commit({ action: 'create', kind: 'task', fields })).toBe(false)
        })
        expect(current.failure).toBe('memberGone')
        expect(current.read.data).toEqual([entry])
    })

    it.each(['update', 'delete'] as const)('refuses a stale %s and fetches the latest version', async action => {
        mocks.match.mockReturnValue({ select: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) })
        const newer = { ...entry, body: 'Changed by someone else' }
        mocks.selectAll.mockResolvedValue({ data: [newer], error: null })
        await act(async () => {
            const saved = await current.commit(action === 'delete' ? { action, entry } : { action, entry, fields: { body: 'My draft' } })
            expect(saved).toBe(false)
        })
        expect(mocks.match).toHaveBeenCalledWith({ workspace_id: 4, id: entry.id, updated_at: entry.updated_at })
        expect(current.failure).toBe('conflict')
        expect(current.read.data).toEqual([newer])
    })
})
