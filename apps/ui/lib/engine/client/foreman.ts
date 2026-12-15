import { checkinsClearedSchema, checkinStartedSchema, FOREMAN_AGENT_ID, foremanCheckinsSchema, memberInstructionsSchema, type ForemanCheckins } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

// What one member asked the Chief of Staff to keep in every one of their conversations.
export async function readMemberInstructions(conn: EngineConnection, memberId: string): Promise<string | null> {
    return request(conn, `/members/${encodeURIComponent(memberId)}/instructions`, { method: 'GET' }, d => memberInstructionsSchema.parse(d).instructions)
}

export async function saveMemberInstructions(conn: EngineConnection, memberId: string, instructions: string | null): Promise<string | null> {
    return request(conn, `/members/${encodeURIComponent(memberId)}/instructions`, { method: 'PUT', body: JSON.stringify({ instructions }) }, d => memberInstructionsSchema.parse(d).instructions)
}

export async function getForemanCheckins(conn: EngineConnection): Promise<ForemanCheckins> {
    return request(conn, `/agents/${FOREMAN_AGENT_ID}/checkins`, { method: 'GET' }, d => foremanCheckinsSchema.parse(d))
}

export async function runForemanCheckin(conn: EngineConnection): Promise<{ runId: string; sessionId: string }> {
    return request(conn, `/agents/${FOREMAN_AGENT_ID}/checkins/run`, { method: 'POST' }, d => checkinStartedSchema.parse(d))
}

export async function clearForemanCheckins(conn: EngineConnection): Promise<number> {
    return request(conn, `/agents/${FOREMAN_AGENT_ID}/checkins`, { method: 'DELETE' }, d => checkinsClearedSchema.parse(d).cleared)
}
