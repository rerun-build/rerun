// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

// The tabs read the board's statuses; folding them needs none.
vi.mock('@/stores/board.store', () => ({ useBoardStore: vi.fn() }))
vi.mock('@/supabase/client', () => ({ createClient: vi.fn() }))

const { foldTabs } = await import('./OpenChatsTabs')

const tabs = (count: number) => Array.from({ length: count }, (_, i) => ({ tab: { uid: `t${i + 1}`, id: `s${i + 1}`, title: `Thread ${i + 1}` }, index: i + 1 }))
const uids = (items: { tab: { uid: string } }[]) => items.map(item => item.tab.uid)

describe('foldTabs', () => {
    it('keeps every tab when they fit, or when there is no limit', () => {
        expect(foldTabs(tabs(3), 1, 3).hidden).toEqual([])
        expect(foldTabs(tabs(6), 1).hidden).toEqual([])
    })

    it('keeps the newest threads in the row and folds the older ones, newest first', () => {
        const { visible, hidden } = foldTabs(tabs(6), 6, 3)
        expect(uids(visible)).toEqual(['t4', 't5', 't6'])
        expect(uids(hidden)).toEqual(['t3', 't2', 't1'])
    })

    it('puts a folded active thread in the place of the oldest visible one', () => {
        const { visible, hidden } = foldTabs(tabs(6), 2, 3)
        expect(uids(visible)).toEqual(['t2', 't5', 't6'])
        expect(uids(hidden)).toEqual(['t4', 't3', 't1'])
    })
})
