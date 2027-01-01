import { pathToFileURL } from 'node:url'
import { mapWithConcurrency } from '@rerun/contracts'
import { formatBytes } from '@rerun/i18n/format'
import type { Database } from '@/app/api/database.types'
import { supportsPublishedFiles } from '../lib/engine/client'
import { siteObjectKey } from '../lib/published/site-path'
import { removeFromMachine, thumbnailKeyBeside, uploadToMachine, versionFolderOf, type MachineTarget } from '../lib/services/publish-machine'
import { PUBLISHED_BUCKET, storageKeysOf } from '../lib/services/publish-storage'
import { createServiceRoleClient } from '../supabase/serviceRole'
import { selectAll, selectCount, selectMaybeSingle } from '../supabase/supabase-helpers'
import { bucketExists, deleteBucket, listBucket, machinesOf, type BucketObject, type Supabase } from './storage-to-engine'

// Moves what coworkers published out of the `published` Storage bucket, onto the machine of each
// workspace, then drops the bucket. Run it from apps/ui, against each Supabase project (a self-hosted
// install included), once its engines are up to date:
//
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/published-to-engine.ts            report only
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/published-to-engine.ts --apply    copy, then serve each link from its machine
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/published-to-engine.ts --purge    empty and delete the bucket
//
// On a self-hosted install, run it on the machine docker compose runs on, with its `.env`.
// Re-runnable: a link already on its machine is left alone, one republished meanwhile too. `--apply`
// deletes nothing from the bucket. `--purge` copies nothing and refuses as long as a link that has a
// machine, or will have one back when its workspace wakes, is still in the bucket. The links of a
// workspace with no machine stop opening with it, until their file is published again.

const WORKSPACES_AT_ONCE = 6
const LINK_COLUMNS = ['id', 'workspace_id', 'agent_id', 'slug', 'kind', 'storage_key', 'files', 'thumbnail_key', 'content_type', 'updated_at'] as const

type PublishedRow = Database['public']['Tables']['published_files']['Row']
type PublishedUpdate = Database['public']['Tables']['published_files']['Update']
export type BucketLink = Pick<PublishedRow, (typeof LINK_COLUMNS)[number]>

// `ready`: its engine keeps published files. `asleep`: no machine now, one again when it wakes.
export type MachineState = 'ready' | 'outdated' | 'unreachable' | 'asleep' | 'none'

export type LinkPlan = { link: BucketLink; bytes: number } & ({ kind: 'copy' } | { kind: 'held'; why: Exclude<MachineState, 'ready' | 'none'> | 'failed' } | { kind: 'drop' } | { kind: 'lost' })

// `sizes`: the bucket, by key. A link whose files are no longer there already answers 404: it holds
// nothing back.
export function planLink(link: BucketLink, machine: MachineState, sizes: ReadonlyMap<string, number>): LinkPlan {
    const stored = storageKeysOf(link).filter(key => sizes.has(key))
    const bytes = stored.reduce((sum, key) => sum + (sizes.get(key) ?? 0), 0)
    if (stored.every(key => key === link.thumbnail_key)) return { link, bytes, kind: 'lost' }
    if (machine === 'none') return { link, bytes, kind: 'drop' }
    return machine === 'ready' ? { link, bytes, kind: 'copy' } : { link, bytes, kind: 'held', why: machine }
}

export function purgeAllowed(plans: readonly LinkPlan[]): boolean {
    return plans.every(plan => plan.kind === 'drop' || plan.kind === 'lost')
}

export type Transfer = { from: string; to: string }

// The version is the date of the publish: a run started again writes the same folder.
export function transfersOf(link: BucketLink, sizes: ReadonlyMap<string, number>): { files: Transfer[]; thumbnail: Transfer | null; storageKey: string } {
    const folder = `${link.slug}/${Date.parse(link.updated_at)}`
    const files = storageKeysOf({ ...link, thumbnail_key: null }).flatMap((from, index) => (sizes.has(from) ? [{ from, to: siteObjectKey(folder, index) }] : []))
    const storageKey = link.kind === 'site' ? folder : siteObjectKey(folder, 0)
    const thumbnail = link.thumbnail_key && sizes.has(link.thumbnail_key) ? { from: link.thumbnail_key, to: thumbnailKeyBeside(storageKey) } : null
    return { files, thumbnail, storageKey }
}

async function transfer(supabase: Supabase, machine: MachineTarget, { from, to }: Transfer, size: number): Promise<void> {
    const { data, error } = await supabase.storage.from(PUBLISHED_BUCKET).download(from).asStream()
    if (error || !data) throw new Error(`cannot download ${from}: ${error?.message ?? 'empty'}`)
    const bytes = await uploadToMachine(machine, to, data, size)
    if (bytes !== size) throw new Error(`${from}: ${size} bytes in the bucket, ${bytes} on the machine`)
}

// The row turns to the machine last, and only if it still names what was copied.
export async function moveLink(supabase: Supabase, machine: MachineTarget, link: BucketLink, sizes: ReadonlyMap<string, number>): Promise<'moved' | 'republished'> {
    const { files, thumbnail, storageKey } = transfersOf(link, sizes)
    for (const file of thumbnail ? [...files, thumbnail] : files) await transfer(supabase, machine, file, sizes.get(file.from) ?? 0)
    const { data, error } = await supabase
        .from('published_files')
        .update<PublishedUpdate>({ stored_on: 'machine', storage_key: storageKey, thumbnail_key: thumbnail?.to ?? null })
        .match({ id: link.id, stored_on: 'bucket', storage_key: link.storage_key, updated_at: link.updated_at })
        .select('id')
    if (error) throw new Error(`cannot update ${link.slug}: ${error.message}`)
    if (data.length > 0) return 'moved'
    // Another run may have turned the row first: its folder is this one, and it is online.
    const { data: now, error: readError } = await selectMaybeSingle(supabase, 'published_files', ['storage_key'] as const, { id: link.id })
    if (readError) throw new Error(`cannot read ${link.slug} again: ${readError.message}`)
    if (now?.storage_key === storageKey) return 'moved'
    await removeFromMachine(machine, versionFolderOf(storageKey))
    return 'republished'
}

function summary(plans: readonly LinkPlan[]): string {
    const groups = Map.groupBy(plans, plan => (plan.kind === 'held' ? `held (${plan.why})` : plan.kind))
    return [...groups].map(([name, group]) => `${name}: ${group.length} links, ${formatBytes(group.reduce((sum, plan) => sum + plan.bytes, 0))}`).join('; ') || 'nothing left in the bucket'
}

type Fleet = { machines: Awaited<ReturnType<typeof machinesOf>>; states: Map<number, MachineState>; engineIds: Map<string, string> }

async function readFleet(supabase: Supabase, workspaceIds: number[]): Promise<Fleet> {
    const machines = await machinesOf(supabase)
    const [{ data: asleep, error: asleepError }, { data: agents, error: agentsError }] = await Promise.all([
        selectAll(supabase, 'workspaces', ['id'] as const, { asleep_at: { notNull: true } }),
        selectAll(supabase, 'agents', ['id', 'engine_agent_id'] as const, {}),
    ])
    if (asleepError || agentsError) throw new Error(`Cannot read the workspaces: ${(asleepError ?? agentsError)?.message}`)
    const sleeping = new Set((asleep ?? []).map(workspace => workspace.id))
    const states = await mapWithConcurrency(workspaceIds, WORKSPACES_AT_ONCE, async (id): Promise<[number, MachineState]> => {
        // An empty machine may already be there while its data comes back.
        if (sleeping.has(id)) return [id, 'asleep']
        const conn = machines.get(id)
        if (!conn) return [id, 'none']
        const reached = await fetch(`${conn.baseUrl}/health`, { signal: AbortSignal.timeout(10_000) }).then(res => res.ok, () => false)
        if (!reached) return [id, 'unreachable']
        return [id, (await supportsPublishedFiles(conn)) ? 'ready' : 'outdated']
    })
    return { machines, states: new Map(states), engineIds: new Map((agents ?? []).flatMap(agent => (agent.engine_agent_id ? [[agent.id, agent.engine_agent_id] as const] : []))) }
}

async function readLinks(supabase: Supabase): Promise<BucketLink[]> {
    const { data, error } = await selectAll(supabase, 'published_files', LINK_COLUMNS, { stored_on: 'bucket' })
    if (error || !data) throw new Error(`Cannot read published_files: ${error?.message ?? 'empty'}`)
    return data
}

async function moveWorkspace(supabase: Supabase, workspaceId: number, plans: LinkPlan[], fleet: Fleet, sizes: ReadonlyMap<string, number>): Promise<LinkPlan[]> {
    const conn = fleet.machines.get(workspaceId)
    const left: LinkPlan[] = []
    let moved = 0
    for (const plan of plans) {
        const engineAgentId = fleet.engineIds.get(plan.link.agent_id)
        if (plan.kind !== 'copy' || !conn || !engineAgentId) {
            left.push(plan)
            continue
        }
        try {
            if ((await moveLink(supabase, { conn, engineAgentId }, plan.link, sizes)) === 'moved') moved += 1
            else console.log(`  ${plan.link.slug}: published again meanwhile, left as it is`)
        } catch (err) {
            console.error(`  ${plan.link.slug}: ${err instanceof Error ? err.message : err}`)
            left.push({ link: plan.link, bytes: plan.bytes, kind: 'held', why: 'failed' })
        }
    }
    if (moved > 0) console.log(`workspace ${workspaceId}: ${moved} links moved`)
    return left
}

// The links that stop opening first, so nothing points into the bucket once it goes.
async function purge(supabase: Supabase, plans: readonly LinkPlan[], objects: readonly BucketObject[]): Promise<void> {
    console.log(`Deleting ${objects.length} files, ${formatBytes(objects.reduce((sum, object) => sum + object.size, 0))}. ${plans.length} links stop opening until their file is published again.`)
    await mapWithConcurrency([...plans], WORKSPACES_AT_ONCE, async ({ link }) => {
        const { error } = await supabase.from('published_files').update<PublishedUpdate>({ stored_on: 'machine', thumbnail_key: null }).match({ id: link.id, stored_on: 'bucket', updated_at: link.updated_at })
        if (error) throw new Error(`Cannot update ${link.slug}: ${error.message}`)
    })
    const { data: left, error } = await selectCount(supabase, 'published_files', { stored_on: 'bucket' })
    if (error || left !== 0) throw new Error(`Not purged: ${left ?? 'some'} links were published to the bucket meanwhile. Run --apply again.`)
    await deleteBucket(supabase, PUBLISHED_BUCKET, objects)
    console.log(`Removed ${objects.length} files and the ${PUBLISHED_BUCKET} bucket.`)
}

async function main(args: string[]): Promise<void> {
    const supabase = createServiceRoleClient()
    if (!(await bucketExists(supabase, PUBLISHED_BUCKET))) {
        console.log(`No ${PUBLISHED_BUCKET} bucket here: nothing to move.`)
        return
    }
    const objects = await listBucket(supabase, PUBLISHED_BUCKET)
    // After the list: a file published in between is then a link missing from it, never a file with no link.
    const links = await readLinks(supabase)
    const sizes = new Map(objects.map(object => [object.key, object.size]))
    const byWorkspace = Map.groupBy(links, link => link.workspace_id)
    const fleet = await readFleet(supabase, [...byWorkspace.keys()])

    const linked = new Set(links.flatMap(storageKeysOf))
    const orphans = objects.filter(object => !linked.has(object.key))
    console.log(`${objects.length} files in the bucket, ${orphans.length} of them (${formatBytes(orphans.reduce((sum, object) => sum + object.size, 0))}) behind no link of the bucket any more.`)

    const plans: LinkPlan[] = []
    const planned = [...byWorkspace].map(([id, group]) => [id, group.map(link => planLink(link, fleet.engineIds.has(link.agent_id) ? (fleet.states.get(id) ?? 'none') : 'none', sizes))] as const)
    await mapWithConcurrency(planned, WORKSPACES_AT_ONCE, async ([id, group]) => {
        console.log(`workspace ${id}: ${summary(group)}`)
        plans.push(...(args.includes('--apply') ? await moveWorkspace(supabase, id, group, fleet, sizes) : group))
    })
    console.log(`Total: ${summary(plans)}`)

    if (!args.includes('--purge')) return
    if (args.includes('--apply') || !purgeAllowed(plans)) {
        console.error('Not purged: run --apply first, on its own, until no link is left to copy or held. Nothing was deleted.')
        process.exitCode = 1
        return
    }
    await purge(supabase, plans, objects)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv.slice(2)).catch(err => {
        console.error(err)
        process.exit(1)
    })
}
