import { describe, expect, it } from 'vitest'

import type { SessionHistoryEntry } from '@rerun/contracts'

import { finishedOlderThan } from './ThreadsSelection'

const NOW = Date.parse('2026-12-21T12:00:00Z')
const thread = (id: string, days: number, status: SessionHistoryEntry['status'] = 'idle') => ({ id, engineSessionId: `engine-${id}`, status, updatedAt: new Date(NOW - days * 86_400_000).toISOString() }) as SessionHistoryEntry

describe('finishedOlderThan', () => {
    const threads = [thread('fresh', 2), thread('week', 10), thread('failed', 40, 'error'), thread('waiting', 40, 'waiting_human'), thread('working', 40, 'working'), thread('live', 100), thread('quarter', 100)]

    it('keeps the finished threads with no move for longer than the period', () => {
        expect(finishedOlderThan(threads, 7, new Set(), NOW).map(entry => entry.id)).toEqual(['week', 'failed', 'live', 'quarter'])
        expect(finishedOlderThan(threads, 90, new Set(), NOW).map(entry => entry.id)).toEqual(['live', 'quarter'])
    })

    it('leaves out a thread that runs right now, whatever its history says', () => {
        expect(finishedOlderThan(threads, 90, new Set(['live']), NOW).map(entry => entry.id)).toEqual(['quarter'])
    })
})
