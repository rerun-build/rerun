import { z } from 'zod'

import { randomUuid } from '@/lib/random-uuid'

// The alerts a member sets for themselves in one workspace (`workspace_members.run_alerts`), and what
// decides when one goes off. The same functions run on the live events and on a week of history, so
// the "would have gone off" of the settings is the count the member would really have heard.

export const RUN_ALERT_KINDS = ['failures', 'routine', 'approvals'] as const

export type RunAlertKind = (typeof RUN_ALERT_KINDS)[number]

// The values each kind steps through: failed runs, failures in a row of one routine, hours an approval waits.
export const ALERT_STEPS: Record<RunAlertKind, readonly number[]> = {
    failures: [1, 2, 3, 5, 10, 20],
    routine: [1, 2, 3],
    approvals: [1, 2, 4, 8, 24, 48],
}

export const FAILURE_WINDOWS = [1, 24, 168] as const

export type FailureWindow = (typeof FAILURE_WINDOWS)[number]

export const ALERT_DEFAULTS: Record<RunAlertKind, number> = { failures: 3, routine: 1, approvals: 4 }

export const RUN_ALERTS_MAX = 20

// The stretch of history the settings replay, and the "this week" of the list.
export const ESTIMATE_WINDOW_MS = 7 * 24 * 3_600_000

// `agentIds` empty means every coworker the member can see.
export type RunAlert = {
    id: string
    kind: RunAlertKind
    agentIds: string[]
    threshold: number
    windowHours: FailureWindow
    enabled: boolean
    email: boolean
}

export const runAlertSchema = z
    .object({
        id: z.string().min(1).max(64),
        kind: z.enum(RUN_ALERT_KINDS),
        agentIds: z.array(z.string().min(1).max(64)).max(200),
        threshold: z.number().int(),
        windowHours: z.union([z.literal(1), z.literal(24), z.literal(168)]),
        enabled: z.boolean(),
        email: z.boolean(),
    })
    .refine(alert => ALERT_STEPS[alert.kind].includes(alert.threshold))

export const runAlertsSchema = z.array(runAlertSchema).max(RUN_ALERTS_MAX)

// What the column holds, read leniently: a rule this version cannot read is dropped rather than
// taking the others down with it.
export function normalizeRunAlerts(raw: unknown): RunAlert[] {
    if (!Array.isArray(raw)) return []
    const seen = new Set<string>()
    const alerts: RunAlert[] = []
    for (const item of raw) {
        const parsed = runAlertSchema.safeParse(item)
        if (!parsed.success || seen.has(parsed.data.id)) continue
        seen.add(parsed.data.id)
        alerts.push({ ...parsed.data, agentIds: [...new Set(parsed.data.agentIds)] })
    }
    return alerts.slice(0, RUN_ALERTS_MAX)
}

export const newRunAlert = (kind: RunAlertKind, patch: Partial<RunAlert> = {}): RunAlert => ({
    id: randomUuid(),
    kind,
    agentIds: [],
    threshold: ALERT_DEFAULTS[kind],
    windowHours: 24,
    enabled: true,
    email: false,
    ...patch,
})

export function upsertAlert(alerts: RunAlert[], next: RunAlert): RunAlert[] {
    return alerts.some(alert => alert.id === next.id) ? alerts.map(alert => (alert.id === next.id ? next : alert)) : [...alerts, next]
}

export const alertCovers = (alert: RunAlert, agentId: string) => alert.agentIds.length === 0 || alert.agentIds.includes(agentId)

const HOUR_MS = 3_600_000

/** The end of one run: failed or not, and the routine it belongs to (`agent:schedule:slug`), null for a chat. */
export type RunEnd = { at: number; agentId: string; failed: boolean; routine: string | null }

/** A question or an approval a coworker asked, and when someone answered it (null while it waits). */
export type WaitingRequest = { id: string; agentId: string; askedAt: number; answeredAt: number | null }

// Failed runs that add up: once their count within the window reaches the threshold, then quiet for a
// whole window, so a coworker failing all afternoon is one alert and not one per run.
export function failuresCrossed(alert: RunAlert, failedAts: number[], lastFiredAt: number | null, at: number): boolean {
    const windowMs = alert.windowHours * HOUR_MS
    const inWindow = failedAts.filter(failedAt => failedAt > at - windowMs && failedAt <= at).length
    return inWindow >= alert.threshold && (lastFiredAt === null || at - lastFiredAt >= windowMs)
}

export function failureFirings(alert: RunAlert, ends: RunEnd[]): number[] {
    const failedAts = ends.filter(end => end.failed && alertCovers(alert, end.agentId)).map(end => end.at).sort((a, b) => a - b)
    const firings: number[] = []
    for (const at of failedAts) if (failuresCrossed(alert, failedAts, firings.at(-1) ?? null, at)) firings.push(at)
    return firings
}

// A routine goes off when its failures in a row reach the threshold, once per streak: a run that
// works starts the count again.
export function routineFirings(alert: RunAlert, ends: RunEnd[]): number[] {
    const streaks = new Map<string, number>()
    const firings: number[] = []
    for (const end of [...ends].sort((a, b) => a.at - b.at)) {
        if (!end.routine || !alertCovers(alert, end.agentId)) continue
        const streak = end.failed ? (streaks.get(end.routine) ?? 0) + 1 : 0
        streaks.set(end.routine, streak)
        if (streak === alert.threshold) firings.push(end.at)
    }
    return firings
}

export const waitedTooLong = (alert: RunAlert, request: WaitingRequest, now: number) => (request.answeredAt ?? now) - request.askedAt > alert.threshold * HOUR_MS

// The requests still waiting past the threshold that this alert has not told about yet.
export function overdueRequests(alert: RunAlert, requests: WaitingRequest[], alreadyTold: ReadonlySet<string>, now: number): WaitingRequest[] {
    return requests.filter(request => request.answeredAt === null && alertCovers(alert, request.agentId) && !alreadyTold.has(request.id) && waitedTooLong(alert, request, now))
}

export type AlertHistory = { ends: RunEnd[]; requests: WaitingRequest[] }

export function estimateFirings(alert: RunAlert, history: AlertHistory, now: number): number {
    if (alert.kind === 'failures') return failureFirings(alert, history.ends).length
    if (alert.kind === 'routine') return routineFirings(alert, history.ends).length
    return history.requests.filter(request => alertCovers(alert, request.agentId) && waitedTooLong(alert, request, now)).length
}

// The row of `notifications` an alert that went off writes, for the one member who set it.
export const RUN_ALERT_EVENT = 'run_alert'

/** What the row of an alert carries: the rule, and the conversation to open (the last failure, the oldest request). */
export type RunAlertFiring = { alertId: string; alertKind: RunAlertKind; conversation: { agentId: string; engineSessionId: string } | null }

export function runAlertOf(row: { event: string; metadata: unknown }): RunAlertFiring | null {
    if (row.event !== RUN_ALERT_EVENT || !row.metadata || typeof row.metadata !== 'object') return null
    const { alertId, alertKind, conversation } = row.metadata as { alertId?: unknown; alertKind?: unknown; conversation?: { agentId?: unknown; engineSessionId?: unknown } | null }
    if (typeof alertId !== 'string' || !RUN_ALERT_KINDS.includes(alertKind as RunAlertKind)) return null
    const opens = conversation && typeof conversation.agentId === 'string' && typeof conversation.engineSessionId === 'string' ? { agentId: conversation.agentId, engineSessionId: conversation.engineSessionId } : null
    return { alertId, alertKind: alertKind as RunAlertKind, conversation: opens }
}
