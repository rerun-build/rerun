import { checkinStartedSchema, type AutomationRoute, type ReasoningEffort, type ScheduleKind, type ScheduleScript } from '@rerun/contracts'

import { engineScheduleSchema, engineSchedulesListSchema, type EngineConnection, type EngineProvider, type EngineSchedule } from '../types'
import { buildHeaders, fetchEngine, refusedRequest, request } from './http'

// A null model means "whatever the agent runs", which is itself the Box default when the agent
// picked nothing. A routine only freezes a pair when someone chose one.
// A script routine runs `body` as a shell command, with no model: `script` says where and how.
export type ScheduleCreateParams = { name: string; description?: string; body: string; cron?: string; runAt?: string; timezone?: string; everyWeeks?: number | null; weeksFrom?: string; enabled?: boolean; connectionId?: string | null; provider?: EngineProvider | null; model?: string | null; effort?: ReasoningEffort | null; smartRoute?: AutomationRoute | null; kind?: ScheduleKind; script?: ScheduleScript | null }
export type ScheduleUpdateParams = { name?: string; description?: string; body?: string; cron?: string; runAt?: string; timezone?: string; everyWeeks?: number | null; weeksFrom?: string; enabled?: boolean; connectionId?: string | null; provider?: EngineProvider | null; model?: string | null; effort?: ReasoningEffort | null; smartRoute?: AutomationRoute | null; kind?: ScheduleKind; script?: ScheduleScript | null }

const schedulesPath = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/schedules`
const schedulePath = (agentId: string, slug: string) => `${schedulesPath(agentId)}/${encodeURIComponent(slug)}`

export async function listSchedules(conn: EngineConnection, agentId: string, init: RequestInit = {}): Promise<EngineSchedule[]> {
    return request(conn, schedulesPath(agentId), { ...init, method: 'GET' }, d => engineSchedulesListSchema.parse(d).schedules)
}

export async function createSchedule(conn: EngineConnection, agentId: string, params: ScheduleCreateParams): Promise<EngineSchedule> {
    return request(conn, schedulesPath(agentId), { method: 'POST', body: JSON.stringify(params) }, d => engineScheduleSchema.parse(d))
}

export async function getSchedule(conn: EngineConnection, agentId: string, slug: string): Promise<EngineSchedule> {
    return request(conn, schedulePath(agentId, slug), { method: 'GET' }, d => engineScheduleSchema.parse(d))
}

export async function updateSchedule(conn: EngineConnection, agentId: string, slug: string, patch: ScheduleUpdateParams): Promise<EngineSchedule> {
    return request(conn, schedulePath(agentId, slug), { method: 'PATCH', body: JSON.stringify(patch) }, d => engineScheduleSchema.parse(d))
}

export async function runScheduleNow(conn: EngineConnection, agentId: string, slug: string): Promise<{ runId: string; sessionId: string }> {
    return request(conn, `${schedulePath(agentId, slug)}/run`, { method: 'POST' }, d => checkinStartedSchema.parse(d))
}

export async function deleteSchedule(conn: EngineConnection, agentId: string, slug: string): Promise<void> {
    const res = await fetchEngine(`${conn.baseUrl}${schedulePath(agentId, slug)}`, { method: 'DELETE', headers: buildHeaders(conn) })
    if (!res.ok && res.status !== 404) throw await refusedRequest(res, 'DELETE', `/agents/${agentId}/schedules/${slug}`)
}
