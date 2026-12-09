import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ChangelogEntryView } from '@/lib/changelog/feed.server'

const markChangelogSeenAction = vi.hoisted(() => vi.fn<(seenAt: string, side: 'app' | 'console') => Promise<void>>(async () => undefined))
vi.mock('@/app/api/_actions/changelog.actions', () => ({ markChangelogSeenAction }))

const { cornerEntries, useChangelogStore } = await import('./changelog.store')

const NOW = Date.parse('2026-12-03T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000

function entry(id: string, daysAgo: number, unread = true): ChangelogEntryView {
    return {
        id,
        slug: id,
        title: id,
        bodyMd: '',
        imageUrl: null,
        imageDarkUrl: null,
        imageAlt: null,
        imageFill: false,
        bannerUrl: null,
        bannerDarkUrl: null,
        publishedAt: new Date(NOW - daysAgo * DAY).toISOString(),
        unread,
    }
}

const INITIAL = useChangelogStore.getState()

beforeEach(() => {
    useChangelogStore.setState(INITIAL, true)
    markChangelogSeenAction.mockClear()
})

describe('the corner card', () => {
    it('shows the unread ones of the last 30 days, newest first, three at most', () => {
        const feed = [entry('a', 1), entry('b', 2), entry('read', 3, false), entry('c', 4), entry('d', 5), entry('old', 31)]
        expect(cornerEntries({ entries: feed, open: false }, NOW).map(e => e.id)).toEqual(['a', 'b', 'c'])
    })

    it('shows nothing once everything is older than 30 days', () => {
        expect(cornerEntries({ entries: [entry('old', 31)], open: false }, NOW)).toEqual([])
    })

    it('steps aside while the dialog is open', () => {
        expect(cornerEntries({ entries: [entry('a', 1)], open: true }, NOW)).toEqual([])
    })
})

describe('opening and dismissing', () => {
    it('opens on the newest unread, the one the card shows', () => {
        useChangelogStore.getState().setFeed({ entries: [entry('a', 1), entry('b', 2), entry('read', 3, false)], seenAt: null, side: 'app' })
        useChangelogStore.getState().openUnread()
        const { open, shown } = useChangelogStore.getState()
        expect(open).toBe(true)
        expect(shown.map(e => e.id)).toEqual(['a', 'b'])
    })

    it('marks everything read on dismiss without opening the dialog', () => {
        const newest = entry('a', 1)
        useChangelogStore.getState().setFeed({ entries: [newest, entry('b', 2)], seenAt: null, side: 'app' })
        useChangelogStore.getState().dismiss()
        const state = useChangelogStore.getState()
        expect(state.open).toBe(false)
        expect(state.entries.every(e => !e.unread)).toBe(true)
        expect(state.seenAt).toBe(newest.publishedAt)
        expect(markChangelogSeenAction).toHaveBeenCalledWith(newest.publishedAt, 'app')
    })

    it('never moves the cursor back', () => {
        const seenAt = new Date(NOW).toISOString()
        useChangelogStore.getState().setFeed({ entries: [entry('a', 1, false)], seenAt, side: 'app' })
        useChangelogStore.getState().dismiss()
        expect(useChangelogStore.getState().seenAt).toBe(seenAt)
        expect(markChangelogSeenAction).not.toHaveBeenCalled()
    })

    it('marks what the dialog showed read when it closes', () => {
        const newest = entry('a', 1)
        useChangelogStore.getState().setFeed({ entries: [newest, entry('b', 2)], seenAt: null, side: 'app' })
        useChangelogStore.getState().openUnread()
        useChangelogStore.getState().close()
        expect(useChangelogStore.getState().entries.every(e => !e.unread)).toBe(true)
        expect(markChangelogSeenAction).toHaveBeenCalledWith(newest.publishedAt, 'app')
    })
})

describe('two feeds, one store', () => {
    it('moves the cursor of the feed it holds', () => {
        const newest = entry('a', 1)
        useChangelogStore.getState().setFeed({ entries: [newest], seenAt: null, side: 'console' })
        useChangelogStore.getState().dismiss()
        expect(markChangelogSeenAction).toHaveBeenCalledWith(newest.publishedAt, 'console')
    })

    it('forgets the feed once it is cleared, so the next screen does not show it', () => {
        useChangelogStore.getState().setFeed({ entries: [entry('a', 1)], seenAt: null, side: 'console' })
        useChangelogStore.getState().openUnread()
        useChangelogStore.getState().clear()
        const state = useChangelogStore.getState()
        expect(state).toMatchObject({ entries: [], shown: [], open: false, seenAt: null, side: null })

        state.dismiss()
        expect(markChangelogSeenAction).not.toHaveBeenCalled()
    })
})
