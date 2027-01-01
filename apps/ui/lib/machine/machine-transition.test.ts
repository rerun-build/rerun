import { describe, expect, it } from 'vitest'

import { backupView, transitionView } from './machine-transition'

const now = new Date('2026-12-11T23:12:00Z')
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()

describe('backupView', () => {
    const running = (minutes: number, expectedMs: number | null) => ({ done: false, startedAt: minutesAgo(minutes), expectedMs })

    it('counts down from the time the previous backup took', () => {
        expect(backupView(running(3, 9 * 60_000), now)).toEqual({ done: false, minutesLeft: 6, progress: 1 / 3 })
    })

    it('says nothing of the time left for a first backup', () => {
        expect(backupView(running(3, null), now)).toEqual({ done: false, minutesLeft: null, progress: null })
    })

    it('stays short of full once the expected time is spent', () => {
        expect(backupView(running(1.2, 60_000), now)).toEqual({ done: false, minutesLeft: 0, progress: 0.95 })
    })

    it('stops promising a time once it runs far longer than the last one', () => {
        expect(backupView(running(20, 10 * 60_000), now)).toEqual({ done: false, minutesLeft: null, progress: null })
    })

    it('has nothing left once it is done', () => {
        expect(backupView({ done: true, startedAt: minutesAgo(3), expectedMs: 9 * 60_000 }, now)).toEqual({ done: true, minutesLeft: null, progress: null })
    })
})

describe('transitionView', () => {
    it('says nothing of the time left when it has no start or no previous duration', () => {
        expect(transitionView({ kind: 'updating', startedAt: minutesAgo(1), expectedMs: null }, now)).toEqual({ kind: 'updating', minutesLeft: null, progress: null })
        expect(transitionView({ kind: 'restarting', startedAt: null, expectedMs: null }, now)).toEqual({ kind: 'restarting', minutesLeft: null, progress: null })
    })
})
