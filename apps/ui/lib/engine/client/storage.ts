import { machineStorageAnswerSchema, type MachineStorageAnswer, type StorageClearRequest } from '@rerun/contracts'

import type { EngineConnection } from '../types'
import { buildHeaders, fetchEngine, refusedRequest, request } from './http'

// What fills the disk of the machine, as last measured. Null on an engine that predates the route.
export async function getMachineStorage(conn: EngineConnection, { fresh = false }: { fresh?: boolean } = {}): Promise<MachineStorageAnswer | null> {
    const path = fresh ? '/storage?fresh=1' : '/storage'
    const res = await fetchEngine(`${conn.baseUrl}${path}`, { headers: buildHeaders(conn), signal: AbortSignal.timeout(10_000) })
    if (res.status === 404) return null
    if (!res.ok) throw await refusedRequest(res, 'GET', '/storage', { quoteBody: false })
    return machineStorageAnswerSchema.parse(await res.json())
}

// Empties the caches, one of them, or the logs: what the coworkers download again, never their work.
export async function clearMachineStorage(conn: EngineConnection, clear: StorageClearRequest): Promise<void> {
    await request(conn, '/storage/clear', { method: 'POST', body: JSON.stringify(clear), signal: AbortSignal.timeout(120_000) }, () => null)
}
