import { describe, expect, it } from 'vitest'

import { estimateFirings, failureFirings, failuresCrossed, newRunAlert, normalizeRunAlerts, overdueRequests, routineFirings, runAlertOf, RUN_ALERT_EVENT, upsertAlert, type RunEnd, type WaitingRequest } from './run-alerts'

const HOUR = 3_600_000
const A = 'agent-a'
const B = 'agent-b'

const fail = (hours: number, agentId = A, routine: string | null = null): RunEnd => ({ at: hours * HOUR, agentId, failed: true, routine })
const work = (hours: number, agentId = A, routine: string | null = null): RunEnd => ({ at: hours * HOUR, agentId, failed: false, routine })

describe('normalizeRunAlerts', () => {
    it('keeps the rules it can read and drops the others', () => {
        const valid = newRunAlert('failures')
        const stored = [valid, { ...valid }, { ...newRunAlert('routine'), threshold: 7 }, { id: 'x', kind: 'unknown' }, 'nonsense', newRunAlert('approvals', { agentIds: [A, A] })]
        const alerts = normalizeRunAlerts(stored)
        expect(alerts.map(alert => alert.kind)).toEqual(['failures', 'approvals'])
        expect(alerts[1].agentIds).toEqual([A])
    })

    it('reads anything that is not a list as no rule', () => {
        expect(normalizeRunAlerts(null)).toEqual([])
        expect(normalizeRunAlerts({ kind: 'failures' })).toEqual([])
    })

    it('replaces a rule in place and adds a new one at the end', () => {
        const first = newRunAlert('failures')
        const second = newRunAlert('routine')
        expect(upsertAlert([first, second], { ...first, threshold: 5 }).map(alert => alert.threshold)).toEqual([5, 1])
        expect(upsertAlert([first], second)).toEqual([first, second])
    })
})

describe('failed runs that add up', () => {
    const alert = newRunAlert('failures', { threshold: 2, windowHours: 24 })

    it('goes off when the count within the window reaches the threshold, then stays quiet for a window', () => {
        const ends = [fail(1), fail(30), fail(31), fail(32), fail(40), fail(56)]
        expect(failureFirings(alert, ends)).toEqual([31 * HOUR, 56 * HOUR])
    })

    it('does not count failures outside the window, successes, nor coworkers it does not follow', () => {
        const onlyB = { ...alert, agentIds: [B] }
        expect(failureFirings(alert, [fail(1), fail(26), work(27)])).toEqual([])
        expect(failureFirings(onlyB, [fail(1), fail(2), fail(3, B)])).toEqual([])
        expect(failureFirings(onlyB, [fail(1, B), fail(2, B)])).toEqual([2 * HOUR])
    })

    it('decides live the way it replays', () => {
        expect(failuresCrossed(alert, [10 * HOUR, 11 * HOUR], null, 11 * HOUR)).toBe(true)
        expect(failuresCrossed(alert, [10 * HOUR, 11 * HOUR], 5 * HOUR, 11 * HOUR)).toBe(false)
        expect(failuresCrossed(alert, [10 * HOUR, 11 * HOUR], 5 * HOUR, 30 * HOUR)).toBe(true)
        expect(failuresCrossed(alert, [10 * HOUR, 11 * HOUR], 5 * HOUR, 40 * HOUR)).toBe(false)
    })
})

describe('a routine that keeps failing', () => {
    const daily = 'agent-a:scheduleSlug:daily'
    const weekly = 'agent-a:scheduleSlug:weekly'

    it('goes off once when its failures in a row reach the threshold, and again after a run that works', () => {
        const alert = newRunAlert('routine', { threshold: 2 })
        const ends = [fail(1, A, daily), fail(2, A, daily), fail(3, A, daily), work(4, A, daily), fail(5, A, daily), fail(6, A, daily)]
        expect(routineFirings(alert, ends)).toEqual([2 * HOUR, 6 * HOUR])
    })

    it('counts each routine apart and leaves the chats out', () => {
        const alert = newRunAlert('routine', { threshold: 2 })
        expect(routineFirings(alert, [fail(1, A, daily), fail(2, A, weekly), fail(3), fail(4)])).toEqual([])
    })

    it('goes off at every failure that follows a success when the threshold is one', () => {
        const alert = newRunAlert('routine', { threshold: 1 })
        expect(routineFirings(alert, [fail(1, A, daily), fail(2, A, daily), work(3, A, daily), fail(4, A, daily)])).toEqual([HOUR, 4 * HOUR])
    })
})

describe('requests left waiting', () => {
    const alert = newRunAlert('approvals', { threshold: 4 })
    const request = (id: string, askedHours: number, answeredHours: number | null, agentId = A): WaitingRequest => ({ id, agentId, askedAt: askedHours * HOUR, answeredAt: answeredHours === null ? null : answeredHours * HOUR })

    it('tells about the requests still waiting past the threshold, once', () => {
        const requests = [request('old', 0, null), request('fresh', 8, null), request('answered', 0, 6), request('told', 0, null)]
        expect(overdueRequests(alert, requests, new Set(['told']), 10 * HOUR).map(found => found.id)).toEqual(['old'])
    })

    it('replays a week: a request counts when it waited past the threshold, answered or not', () => {
        const requests = [request('long', 0, 6), request('short', 0, 2), request('waiting', 2, null), request('other', 0, 9, B)]
        expect(estimateFirings({ ...alert, agentIds: [A] }, { ends: [], requests }, 10 * HOUR)).toBe(2)
    })
})

describe('runAlertOf', () => {
    it('reads the row an alert wrote, and nothing else', () => {
        const conversation = { agentId: A, engineSessionId: 's1' }
        expect(runAlertOf({ event: RUN_ALERT_EVENT, metadata: { alertId: 'r1', alertKind: 'failures', conversation } })).toEqual({ alertId: 'r1', alertKind: 'failures', conversation })
        expect(runAlertOf({ event: RUN_ALERT_EVENT, metadata: { alertId: 'r1', alertKind: 'approvals', conversation: null } })).toEqual({ alertId: 'r1', alertKind: 'approvals', conversation: null })
        expect(runAlertOf({ event: 'agent.notification', metadata: { alertId: 'r1', alertKind: 'failures' } })).toBeNull()
        expect(runAlertOf({ event: RUN_ALERT_EVENT, metadata: { alertId: 'r1', alertKind: 'other' } })).toBeNull()
    })
})
