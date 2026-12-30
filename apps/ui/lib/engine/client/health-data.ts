import { healthSharingStateSchema, type EngineSetHealthSharing, type HealthSharingAnswer, type SendHealthDays } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { request } from './http'

const pathOf = (memberId: string) => `/members/${encodeURIComponent(memberId)}/health-data`

export async function readHealthSharing(conn: EngineConnection, memberId: string): Promise<HealthSharingAnswer> {
    return request(conn, pathOf(memberId), { method: 'GET' }, d => healthSharingStateSchema.parse(d))
}

export async function setHealthSharing(conn: EngineConnection, memberId: string, sharing: EngineSetHealthSharing): Promise<HealthSharingAnswer> {
    return request(conn, pathOf(memberId), { method: 'PUT', body: JSON.stringify(sharing) }, d => healthSharingStateSchema.parse(d))
}

export async function sendHealthDays(conn: EngineConnection, memberId: string, sent: SendHealthDays): Promise<HealthSharingAnswer> {
    return request(conn, `${pathOf(memberId)}/days`, { method: 'POST', body: JSON.stringify(sent) }, d => healthSharingStateSchema.parse(d))
}

export async function forgetHealthData(conn: EngineConnection, memberId: string): Promise<HealthSharingAnswer> {
    return request(conn, pathOf(memberId), { method: 'DELETE' }, d => healthSharingStateSchema.parse(d))
}
