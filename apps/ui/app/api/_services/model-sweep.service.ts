import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { DAY_MS, MAX_RETIREMENTS_PER_CALL, mapWithConcurrency, normalizeModelPins, type ModelRetirement, type Provider } from '@rerun/contracts'
import { reportModelRetirements } from '@rerun/cloud/model-watch'
import { toJson } from '@rerun/db/json'

import type { Database } from '@/app/api/database.types'
import { findWorkspaceEngine } from '@/app/api/_services/workspace-engine.service'
import { listConnections, patchConnection, retireModels, supportsModelCatalog } from '@/lib/engine/client'
import { aiModelKey, type AiModelRow } from '@/lib/engine/model-discovery'
import { catalogPatchFor, cliListedModels, cliSeenRows, renamedModelPins, retirementsFor } from '@/lib/engine/model-sweep'
import { selectAll, selectMany } from '@/supabase/supabase-helpers'

import { readAiModels, writeAiModels } from './model-discovery.service'

type Client = SupabaseClient<Database>
type MemberUpdate = Database['public']['Tables']['workspace_members']['Update']

// A box restored from an archive weeks later still names what retired meanwhile.
const RETIREMENTS_KEPT_DAYS = 90
const ENGINES_AT_ONCE = 4

export type ModelSweep = { engines: number; failed: number; connectionsUpdated: number; agentsMoved: number; cliModelsSeen: number; reported: number }

const retirementsOf = (rows: readonly AiModelRow[], now: number): ModelRetirement[] =>
    rows.flatMap(row => (row.retired_at && row.successor_id && now - Date.parse(row.retired_at) < RETIREMENTS_KEPT_DAYS * DAY_MS ? [{ provider: row.provider as Provider, from: row.model_id, to: row.successor_id }] : []))

// When the discovery first ran: a connection never swept takes the models found after it.
const bootstrapOf = (rows: readonly AiModelRow[], now: number) => new Date(Math.min(now, ...rows.map(row => Date.parse(row.first_seen_at)))).toISOString()

async function sweepMemberPins(supabase: Client, workspaceId: number, providerOf: (connectionId: string) => string | undefined, retirements: ModelRetirement[]): Promise<void> {
    if (!retirements.length) return
    const { data: members, error } = await selectMany(supabase, 'workspace_members', ['user_id', 'pinned_models'] as const, { workspace_id: workspaceId })
    if (error) throw new Error(error.message)
    for (const member of members ?? []) {
        const pins = renamedModelPins(normalizeModelPins(member.pinned_models), providerOf, retirements)
        if (!pins) continue
        const { error: write } = await supabase.from('workspace_members').update<MemberUpdate>({ pinned_models: toJson(pins) }).eq('workspace_id', workspaceId).eq('user_id', member.user_id)
        if (write) throw new Error(write.message)
    }
}

// Every claimed engine of the fleet, once a day after the discovery: its connections take the models
// discovered since and their windows, the pins of a retired model move to its successor, and what the
// subscriptions' CLIs list for its accounts is kept for the catalogue. One engine that fails leaves the
// others going; tomorrow's sweep tries it again.
export async function sweepModels(supabase: Client, { outages = [] }: { outages?: string[] } = {}, now = Date.now()): Promise<ModelSweep> {
    const rows = await readAiModels(supabase)
    const retirements = retirementsOf(rows, now)
    const bootstrapAt = bootstrapOf(rows, now)
    const at = new Date(now).toISOString()
    const { data: boxes, error } = await selectAll(supabase, 'engine_pool', ['claimed_by_workspace_id'] as const, { status: 'claimed', claimed_by_workspace_id: { notNull: true } })
    if (error) throw new Error(error.message)
    const workspaceIds = [...new Set(boxes.map(box => box.claimed_by_workspace_id).filter((id): id is number => id !== null))]

    const sweep: ModelSweep = { engines: 0, failed: 0, connectionsUpdated: 0, agentsMoved: 0, cliModelsSeen: 0, reported: 0 }
    const moved = new Map<string, number>()
    const listed = new Map<string, { provider: string; modelId: string }>()

    await mapWithConcurrency(workspaceIds, ENGINES_AT_ONCE, async workspaceId => {
        try {
            const engine = await findWorkspaceEngine(workspaceId)
            // A box older than the sweep would drop `catalogSyncedAt`, and get back every day a model a
            // member switched off: it waits for its update.
            if (!engine || !(await supportsModelCatalog(engine.conn))) return
            const list = await listConnections(engine.conn)
            sweep.engines++
            for (const model of cliListedModels(list.connections)) listed.set(aiModelKey(model.provider, model.modelId), model)
            for (const connection of list.connections) {
                const patch = catalogPatchFor(connection, rows, bootstrapAt, at)
                if (!patch) continue
                await patchConnection(engine.conn, connection.id, patch)
                sweep.connectionsUpdated++
            }
            const due = retirementsFor(list.connections, retirements)
            for (let i = 0; i < due.length; i += MAX_RETIREMENTS_PER_CALL) {
                const batch = due.slice(i, i + MAX_RETIREMENTS_PER_CALL)
                const result = await retireModels(engine.conn, batch)
                sweep.agentsMoved += result.agentsMoved
                if (!result.agentsMoved) continue
                for (const retirement of batch) {
                    const key = aiModelKey(retirement.provider, retirement.from)
                    moved.set(key, (moved.get(key) ?? 0) + result.agentsMoved)
                }
            }
            const providerOf = (connectionId: string) => list.connections.find(connection => connection.id === connectionId)?.provider
            await sweepMemberPins(supabase, workspaceId, providerOf, due)
        } catch (err) {
            sweep.failed++
            console.error('[model-sweep] engine left as it is', workspaceId, err)
        }
    })

    const seen = cliSeenRows([...listed.values()], rows, at)
    await writeAiModels(supabase, seen)
    sweep.cliModelsSeen = seen.length

    const unreported = rows.filter(row => row.retired_at && !row.retirement_reported_at)
    if (unreported.length || outages.length) {
        await reportModelRetirements({
            retired: unreported.map(row => ({ provider: row.provider, model: row.model_id, successor: row.successor_id, coworkersMoved: moved.get(aiModelKey(row.provider, row.model_id)) ?? 0 })),
            outages,
        })
        await writeAiModels(
            supabase,
            unreported.map(row => ({ ...row, retirement_reported_at: at })),
        )
        sweep.reported = unreported.length
    }
    return sweep
}
