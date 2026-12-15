import { describe, expect, it } from 'vitest'

import { expiryOf, isFolderRule, isLive, liveApproval, newApproval, timeLeft } from './coworker-approvals.js'

const NOW = new Date('2026-12-15T10:00:00Z')

describe('the approvals of the coworkers on a computer', () => {
    it('ends a mode after the duration picked', () => {
        expect(expiryOf('none', NOW)).toBeNull()
        expect(expiryOf('hour', NOW)).toBe('2026-12-15T11:00:00.000Z')
        expect(expiryOf('week', NOW)).toBe('2026-12-22T10:00:00.000Z')
        const tonight = new Date(expiryOf('tonight', NOW)!)
        expect([tonight.getHours(), tonight.getMinutes(), tonight.getSeconds()]).toEqual([23, 59, 59])
    })

    it('reads a mode as live until its end', () => {
        expect(isLive(null, NOW)).toBe(true)
        expect(isLive('2026-12-15T10:00:01Z', NOW)).toBe(true)
        expect(isLive('2026-12-15T10:00:00Z', NOW)).toBe(false)
        const settings = { coworkers: [{ agentId: 'a', mode: 'full' as const, expiresAt: '2026-12-15T09:00:00Z' }, { agentId: 'b', mode: 'ask' as const, expiresAt: null }] }
        expect(liveApproval(settings, 'a', NOW)).toBeNull()
        expect(liveApproval(settings, 'b', NOW)?.mode).toBe('ask')
        expect(liveApproval(settings, 'c', NOW)).toBeNull()
    })

    it('lists a new coworker at the other end of the computer mode, with no end date', () => {
        expect(newApproval('a', 'ask')).toEqual({ agentId: 'a', mode: 'full', expiresAt: null })
        expect(newApproval('a', 'remember')).toEqual({ agentId: 'a', mode: 'full', expiresAt: null })
        expect(newApproval('a', 'full')).toEqual({ agentId: 'a', mode: 'ask', expiresAt: null })
    })

    it('tells a folder from a program in Always asks', () => {
        expect(['git', 'git push', '~/.ssh', '/Volumes/Clients', 'C:\\Clients'].map(isFolderRule)).toEqual([false, false, true, true, true])
    })

    it('says what is left before an end without Intl.RelativeTimeFormat, rounded up', () => {
        expect(timeLeft('2026-12-15T10:20:00Z', NOW)).toEqual({ unit: 'minute', count: 20 })
        expect(timeLeft('2026-12-15T14:30:00Z', NOW)).toEqual({ unit: 'hour', count: 5 })
        expect(timeLeft('2026-12-17T11:00:00Z', NOW)).toEqual({ unit: 'day', count: 3 })
        const aSecondLater = new Date(NOW.getTime() + 1000)
        expect(timeLeft(expiryOf('hour', NOW)!, aSecondLater)).toEqual({ unit: 'hour', count: 1 })
        expect(timeLeft(expiryOf('week', NOW)!, aSecondLater)).toEqual({ unit: 'day', count: 7 })
    })
})
