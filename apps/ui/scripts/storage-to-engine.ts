import { mapWithConcurrency } from '@rerun/contracts'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/app/api/database.types'
import { buildBaseUrl } from '../lib/engine/base-url'
import type { EngineConnection } from '../lib/engine/types'
import { selectAll } from '../supabase/supabase-helpers'

// What the scripts that empty a Storage bucket into the machines of the workspaces share.

const REMOVE_BATCH = 100
const FOLDERS_AT_ONCE = 16

export type Supabase = SupabaseClient<Database>
export type BucketObject = { key: string; size: number }

export async function bucketExists(supabase: Supabase, bucket: string): Promise<boolean> {
    const { data, error } = await supabase.storage.getBucket(bucket)
    if (error && !/not found/i.test(error.message)) throw new Error(`Cannot read the ${bucket} bucket: ${error.message}`)
    return !!data
}

export async function listBucket(supabase: Supabase, bucket: string, prefix = ''): Promise<BucketObject[]> {
    const objects: BucketObject[] = []
    const folders: string[] = []
    for (let offset = 0; ; offset += 1000) {
        const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 1000, offset })
        if (error) throw new Error(`Cannot list ${bucket}/${prefix}: ${error.message}`)
        for (const entry of data) {
            const key = prefix ? `${prefix}/${entry.name}` : entry.name
            // A folder of Storage is a prefix, listed with no id.
            if (entry.id === null) folders.push(key)
            else objects.push({ key, size: Number(entry.metadata?.size ?? 0) })
        }
        if (data.length < 1000) break
    }
    // Side by side at the root only, where the workspaces are.
    const inside = await mapWithConcurrency(folders, prefix ? 1 : FOLDERS_AT_ONCE, folder => listBucket(supabase, bucket, folder))
    return objects.concat(...inside)
}

export async function deleteBucket(supabase: Supabase, bucket: string, objects: readonly BucketObject[]): Promise<void> {
    const keys = objects.map(object => object.key)
    for (let start = 0; start < keys.length; start += REMOVE_BATCH) {
        const { error } = await supabase.storage.from(bucket).remove(keys.slice(start, start + REMOVE_BATCH))
        if (error) throw new Error(`Cannot empty ${bucket}: ${error.message}`)
    }
    const { error } = await supabase.storage.deleteBucket(bucket)
    if (error) throw new Error(`Cannot delete ${bucket}: ${error.message}`)
}

// The engine docker compose starts is recorded at its name on the Docker network, which the host this
// script runs on does not resolve: it reaches that engine on the port compose publishes instead.
export function reachableEngineUrl(host: string, env: Record<string, string | undefined>): string {
    const baseUrl = buildBaseUrl(host)
    const composeEngine = buildBaseUrl(env.RERUN_ENGINE_URL?.trim() || 'http://engine:3000')
    return baseUrl === composeEngine ? `http://localhost:${env.RERUN_ENGINE_PORT?.trim() || 3001}` : baseUrl
}

export async function machinesOf(supabase: Supabase): Promise<Map<number, EngineConnection>> {
    const { data, error } = await selectAll(supabase, 'engine_pool', ['claimed_by_workspace_id', 'engine_host', 'engine_api_key'] as const, { claimed_by_workspace_id: { notNull: true } })
    if (error) throw new Error(`Cannot read engine_pool: ${error.message}`)
    return new Map(
        (data ?? []).flatMap(row => (row.claimed_by_workspace_id && row.engine_host ? [[row.claimed_by_workspace_id, { baseUrl: reachableEngineUrl(row.engine_host, process.env), apiKey: row.engine_api_key, workspaceId: row.claimed_by_workspace_id }] as const] : [])),
    )
}
