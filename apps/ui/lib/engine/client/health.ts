import type { MachineResources } from '@rerun/contracts'

import { engineDoctorSchema, engineHealthSchema, engineUpdateResultSchema, machineResourcesAnswerSchema, type EngineConnection, type EngineDoctor, type EngineHealth, type EngineUpdateResult } from '../types'
import { buildHeaders, DEFAULT_TIMEOUT_MS, fetchEngine, refusedRequest, request } from './http'

export async function getEngineHealth(conn: EngineConnection, timeoutMs = 5000): Promise<EngineHealth> {
    return request(conn, '/health', { method: 'GET', signal: AbortSignal.timeout(timeoutMs) }, d => engineHealthSchema.parse(d))
}

// The last sample of the machine with the coworkers that hold the most memory, which /health leaves
// out because it answers without the key. Null on an engine that predates the route, or that cannot
// read its machine.
export async function getMachineResources(conn: EngineConnection): Promise<MachineResources | null> {
    const res = await fetchEngine(`${conn.baseUrl}/resources`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(5000) })
    if (res.status === 404) return null
    if (!res.ok) throw await refusedRequest(res, 'GET', '/resources', { quoteBody: false })
    return machineResourcesAnswerSchema.parse(await res.json()).resources
}

// Null on an engine that predates the route: the caller judges it on /health alone then.
export async function getEngineDoctor(conn: EngineConnection): Promise<EngineDoctor | null> {
    const res = await fetchEngine(`${conn.baseUrl}/doctor`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS) })
    if (res.status === 404) return null
    if (!res.ok) throw await refusedRequest(res, 'GET', '/doctor', { quoteBody: false })
    return engineDoctorSchema.parse(await res.json())
}

// What a box needs to install a prebuilt release: the URL is signed for a short while.
export type EngineUpdateArtifact = { url: string; sha256: string; commit: string; bytes?: number }

// Without an artifact the engine pulls and rebuilds its checkout; with one it downloads the release.
export async function requestEngineUpdate(conn: EngineConnection, force = false, artifact?: EngineUpdateArtifact): Promise<EngineUpdateResult> {
    return request(conn, '/update', { method: 'POST', body: JSON.stringify({ force, ...(artifact ? { artifact } : {}) }), signal: AbortSignal.timeout(15000) }, d => engineUpdateResultSchema.parse(d))
}
