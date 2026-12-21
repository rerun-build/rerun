import { meetingSchema, type Meeting } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

const meetingPath = (agentId: string, meetingId: string) => `/agents/${encodeURIComponent(agentId)}/meetings/${encodeURIComponent(meetingId)}`

export async function getMeeting(conn: EngineConnection, agentId: string, meetingId: string): Promise<Meeting> {
    return request(conn, meetingPath(agentId, meetingId), { method: 'GET' }, d => meetingSchema.parse(d))
}

export async function leaveMeeting(conn: EngineConnection, agentId: string, meetingId: string): Promise<Meeting> {
    return request(conn, `${meetingPath(agentId, meetingId)}/leave`, { method: 'POST' }, d => meetingSchema.parse(d))
}

export async function retryMeeting(conn: EngineConnection, agentId: string, meetingId: string): Promise<Meeting> {
    return request(conn, `${meetingPath(agentId, meetingId)}/retry`, { method: 'POST' }, d => meetingSchema.parse(d))
}
