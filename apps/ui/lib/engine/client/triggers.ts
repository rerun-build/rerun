import { heldRunResultSchema, type AutomationRoute, type MessagesTrigger, type ReasoningEffort, type TriggerHoldReason, type TriggerVerification } from '@rerun/contracts'

import { engineTriggerSchema, engineTriggersListSchema, type EngineConnection, type EngineProvider, type EngineTrigger, type EngineTriggerMethod } from '../types'
import { buildHeaders, DEFAULT_TIMEOUT_MS, fetchEngine, refusedRequest, request } from './http'

// Triggers are the public webhook URLs of an agent.
type TriggerCheckParams = { verification?: TriggerVerification | null; trusted?: boolean; deliveryHeader?: string | null; conversationKey?: string | null; managedBy?: string | null; messages?: MessagesTrigger }
export type TriggerCreateParams = TriggerCheckParams & { name: string; description?: string; body: string; methods?: EngineTriggerMethod[]; enabled?: boolean; connectionId?: string | null; provider?: EngineProvider | null; model?: string | null; effort?: ReasoningEffort | null; smartRoute?: AutomationRoute | null }
export type TriggerUpdateParams = TriggerCheckParams & { description?: string; body?: string; methods?: EngineTriggerMethod[]; enabled?: boolean; connectionId?: string | null; provider?: EngineProvider | null; model?: string | null; effort?: ReasoningEffort | null; smartRoute?: AutomationRoute | null }
// `hold` only to a box that lists ENGINE_CAPABILITY_HELD_TRIGGER: an older one would run the call.
// `fromMember` only once the hub checked the sender is a member: the engine then skips the screening.
export type TriggerFirePayload = { token: string; method: EngineTriggerMethod; query: string; contentType: string; body: string; bodyBytes: number; headers?: Record<string, string>; hold?: TriggerHoldReason; fromMember?: true }
// `held`: the screening read the payload as orders planted for the coworker, and nothing was run;
// `verified` when the trigger checked who sent it.
// `duplicate`: the trigger already took this delivery in, and nothing was run again.
// `queued`: the call's conversation was busy, its run starts once the conversation is free.
export type TriggerFireOutcome = { fired: true; status: number; runId: string; sessionId?: string; queued?: boolean } | { fired: false; status: number; allow?: EngineTriggerMethod[]; held?: boolean; verified?: boolean; duplicate?: boolean; sessionId?: string }

const triggersPath = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/triggers`
const triggerPath = (agentId: string, slug: string) => `${triggersPath(agentId)}/${encodeURIComponent(slug)}`

export async function listTriggers(conn: EngineConnection, agentId: string): Promise<EngineTrigger[]> {
    return request(conn, triggersPath(agentId), { method: 'GET' }, d => engineTriggersListSchema.parse(d).triggers)
}

export async function createTrigger(conn: EngineConnection, agentId: string, params: TriggerCreateParams): Promise<EngineTrigger> {
    return request(conn, triggersPath(agentId), { method: 'POST', body: JSON.stringify(params) }, d => engineTriggerSchema.parse(d))
}

export async function getTrigger(conn: EngineConnection, agentId: string, slug: string): Promise<EngineTrigger> {
    return request(conn, triggerPath(agentId, slug), { method: 'GET' }, d => engineTriggerSchema.parse(d))
}

export async function updateTrigger(conn: EngineConnection, agentId: string, slug: string, patch: TriggerUpdateParams): Promise<EngineTrigger> {
    return request(conn, triggerPath(agentId, slug), { method: 'PATCH', body: JSON.stringify(patch) }, d => engineTriggerSchema.parse(d))
}

export async function rotateTriggerToken(conn: EngineConnection, agentId: string, slug: string): Promise<EngineTrigger> {
    return request(conn, `${triggerPath(agentId, slug)}/rotate`, { method: 'POST' }, d => engineTriggerSchema.parse(d))
}

export async function deleteTrigger(conn: EngineConnection, agentId: string, slug: string): Promise<void> {
    const res = await fetchEngine(`${conn.baseUrl}${triggerPath(agentId, slug)}`, { method: 'DELETE', headers: buildHeaders(conn) })
    if (!res.ok && res.status !== 404) throw await refusedRequest(res, 'DELETE', `/agents/${agentId}/triggers/${slug}`)
}

// Not routed through `request`, which turns every non-2xx into an EngineRequestError: the public
// webhook route has to tell a wrong token (404) from a wrong method (405) to answer correctly.
export async function fireTrigger(conn: EngineConnection, agentId: string, slug: string, payload: TriggerFirePayload, signal?: AbortSignal): Promise<TriggerFireOutcome> {
    const res = await fetchEngine(`${conn.baseUrl}${triggerPath(agentId, slug)}/fire`, {
        method: 'POST',
        headers: buildHeaders(conn),
        body: JSON.stringify(payload),
        signal: signal ?? AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
    })
    const data = (await res.json().catch(() => ({}))) as { runId?: string | null; sessionId?: string | null; allow?: EngineTriggerMethod[]; held?: boolean; verified?: boolean; duplicate?: boolean; queued?: boolean }
    // The engine answers 202 to a fired trigger. A 200 counts too, so the engine can move to it later
    // without breaking a hub that is already deployed: the hub ships before the fleet updates.
    const accepted = res.status === 200 || res.status === 202
    if (accepted && data.held === true) return { fired: false, status: res.status, held: true, sessionId: data.sessionId ?? undefined, ...(data.verified === true ? { verified: true } : {}) }
    if (accepted && data.duplicate === true) return { fired: false, status: res.status, duplicate: true }
    if (accepted && data.runId) return { fired: true, status: res.status, runId: data.runId, sessionId: data.sessionId ?? undefined, ...(data.queued === true ? { queued: true } : {}) }
    return { fired: false, status: res.status, allow: data.allow }
}

// Runs the message the screening held in a conversation, as its trigger would have run it.
export async function runHeldMessage(conn: EngineConnection, agentId: string, sessionId: string): Promise<{ runId: string }> {
    return request(conn, `/agents/${encodeURIComponent(agentId)}/sessions/${encodeURIComponent(sessionId)}/held/run`, { method: 'POST' }, d => heldRunResultSchema.parse(d))
}
