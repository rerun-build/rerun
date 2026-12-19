import 'server-only'
import type { CatalogUpdate, ConnectionsList } from '@rerun/contracts'

import { buildCatalogUpdates } from '@/lib/engine/model-catalog'
import { createServiceRoleClient } from '@/supabase/serviceRole'

import { readAiModels } from './model-discovery.service'

// The discovery writes once a day: a hub reads its table at most every ten minutes.
const FRESH_MS = 10 * 60_000
let cached: { updates: Map<string, CatalogUpdate>; readAt: number } | null = null

async function catalogUpdates(now = Date.now()): Promise<Map<string, CatalogUpdate>> {
    if (cached && now - cached.readAt < FRESH_MS) return cached.updates
    try {
        const updates = buildCatalogUpdates(await readAiModels(createServiceRoleClient()), now)
        cached = { updates, readAt: now }
        return updates
    } catch (err) {
        // A table that does not answer leaves the catalogue the code wrote: the picker still opens.
        console.warn('[model-catalog] ai_models unread, the code catalogue stands', err)
        return cached?.updates ?? new Map()
    }
}

// Every connection of a box carries what the discovery found for its provider since this build.
export async function withCatalogUpdates(list: ConnectionsList): Promise<ConnectionsList> {
    const updates = await catalogUpdates()
    if (updates.size === 0) return list
    return { ...list, connections: list.connections.map(connection => (updates.has(connection.provider) ? { ...connection, catalogUpdate: updates.get(connection.provider) } : connection)) }
}
