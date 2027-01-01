import { pathToFileURL } from 'node:url'
import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { EngineRequestError } from '../lib/engine/client/errors'
import { agentFilesBase, listFiles, uploadFileStream } from '../lib/engine/client/files'
import type { EngineConnection } from '../lib/engine/types'
import { createServiceRoleClient } from '../supabase/serviceRole'
import { bucketExists, deleteBucket, listBucket, machinesOf, type BucketObject, type Supabase } from './storage-to-engine'

// Moves the files people attached to Chief of Staff conversations out of the `foreman-files` Storage
// bucket, into the Chief of Staff's folder on each workspace's machine, then drops the bucket (RER-1804).
// Run it once, from apps/ui, against each Supabase project (a self-hosted install included):
//
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/foreman-files-to-engine.ts            report only
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/foreman-files-to-engine.ts --apply    copy
//   ../engine/node_modules/.bin/tsx --env-file=.env scripts/foreman-files-to-engine.ts --purge    empty and delete the bucket
//
// On a self-hosted install, run it on the machine docker compose runs on, with its `.env`.
// Add `--env-file=.env.profile.staging` after `.env` to target staging. `--purge` copies first and
// deletes nothing unless every file of a workspace with a machine is on that machine, same size. The
// files of a workspace with no machine (archived or torn down) go with the bucket: its conversations
// are not on any machine either. Re-runnable: a file already on the machine is not written again.

const BUCKET = 'foreman-files'

export type ForemanFile = BucketObject & { workspaceId: number; dir: string; name: string }

// `<workspace>/<member>/<conversation>/<path>`: the path is where the conversation's marker points,
// and where the file lands in the Chief of Staff's folder. Names are already unique (a time and a token).
export function parseBucketKey(object: BucketObject): ForemanFile | null {
    const [workspace, member, conversation, ...path] = object.key.split('/')
    const name = path.pop()
    if (!/^\d+$/.test(workspace ?? '') || !member || !conversation || !name) return null
    return { ...object, workspaceId: Number(workspace), dir: path.join('/'), name }
}

export type MigrationStep =
    | { kind: 'copy'; file: ForemanFile }
    | { kind: 'done'; file: ForemanFile }
    | { kind: 'drop'; file: ForemanFile }
    | { kind: 'conflict'; file: ForemanFile; onMachine: number }

// `onMachine` holds the size of each file already in the folder, by its path there.
export function planFile(file: ForemanFile, hasMachine: boolean, onMachine: ReadonlyMap<string, number>): MigrationStep {
    if (!hasMachine) return { kind: 'drop', file }
    const size = onMachine.get(filePath(file))
    if (size === undefined) return { kind: 'copy', file }
    return size === file.size ? { kind: 'done', file } : { kind: 'conflict', file, onMachine: size }
}

export function purgeAllowed(steps: readonly MigrationStep[]): boolean {
    return steps.every(step => step.kind === 'done' || step.kind === 'drop')
}

function filePath(file: Pick<ForemanFile, 'dir' | 'name'>): string {
    return file.dir ? `${file.dir}/${file.name}` : file.name
}

const FOLDER = agentFilesBase(FOREMAN_AGENT_ID)

// What the Chief of Staff's folder already holds in the folders the bucket's files go to.
async function filesOnMachine(conn: EngineConnection, dirs: Iterable<string>): Promise<Map<string, number>> {
    const sizes = new Map<string, number>()
    for (const dir of new Set(dirs)) {
        const entries = await listFiles(conn, FOLDER, dir).catch(err => {
            if (err instanceof EngineRequestError && err.status === 404) return []
            throw err
        })
        for (const entry of entries) if (entry.type === 'file') sizes.set(filePath({ dir, name: entry.name }), entry.size)
    }
    return sizes
}

async function planWorkspace(workspaceId: number, files: ForemanFile[], conn: EngineConnection | undefined): Promise<MigrationStep[]> {
    if (!conn) return files.map(file => planFile(file, false, new Map()))
    // A machine that cannot be read leaves every file to copy, which holds `--purge` back.
    const onMachine = await filesOnMachine(conn, files.map(file => file.dir)).catch(err => {
        console.error(`  workspace ${workspaceId}: cannot read the Chief of Staff's folder: ${err instanceof Error ? err.message : err}`)
        return new Map<string, number>()
    })
    return files.map(file => planFile(file, true, onMachine))
}

async function copy(supabase: Supabase, conn: EngineConnection, file: ForemanFile): Promise<void> {
    const { data, error } = await supabase.storage.from(BUCKET).download(file.key)
    if (error || !data) throw new Error(`Cannot download ${file.key}: ${error?.message ?? 'empty'}`)
    await uploadFileStream(conn, FOLDER, { dir: file.dir, name: file.name, body: data.stream(), size: data.size })
}

function tally(steps: readonly MigrationStep[]): Record<MigrationStep['kind'], number> {
    const counts = { copy: 0, done: 0, drop: 0, conflict: 0 }
    for (const step of steps) counts[step.kind] += 1
    return counts
}

async function main(args: string[]): Promise<void> {
    const purge = args.includes('--purge')
    const apply = purge || args.includes('--apply')
    const supabase = createServiceRoleClient()

    if (!(await bucketExists(supabase, BUCKET))) {
        console.log(`No ${BUCKET} bucket here: nothing to move.`)
        return
    }

    const objects = await listBucket(supabase, BUCKET)
    const unreadable = objects.filter(object => !parseBucketKey(object))
    const files = objects.flatMap(object => parseBucketKey(object) ?? [])
    const byWorkspace = Map.groupBy(files, file => file.workspaceId)
    const machines = await machinesOf(supabase)
    console.log(`${files.length} files in ${byWorkspace.size} workspaces, ${[...byWorkspace.keys()].filter(id => machines.has(id)).length} of them with a machine.`)
    for (const object of unreadable) console.warn(`  not a conversation's file, left aside: ${object.key}`)

    const steps: MigrationStep[] = []
    for (const [workspaceId, workspaceFiles] of byWorkspace) {
        const conn = machines.get(workspaceId)
        let planned = await planWorkspace(workspaceId, workspaceFiles, conn)
        if (apply && conn && planned.some(step => step.kind === 'copy')) {
            for (const step of planned) {
                if (step.kind !== 'copy') continue
                await copy(supabase, conn, step.file).catch(err => console.error(`  workspace ${workspaceId}: ${err instanceof Error ? err.message : err}`))
            }
            planned = await planWorkspace(workspaceId, workspaceFiles, conn)
        }
        const counts = tally(planned)
        console.log(`workspace ${workspaceId}: ${conn ? 'machine' : 'no machine'}, ${JSON.stringify(counts)}`)
        for (const step of planned) if (step.kind === 'conflict') console.warn(`  ${step.file.key}: ${step.file.size} bytes in the bucket, ${step.onMachine} on the machine`)
        steps.push(...planned)
    }
    console.log(`Total: ${JSON.stringify(tally(steps))}`)

    if (!purge) return
    if (unreadable.length > 0 || !purgeAllowed(steps)) {
        console.error('Not purged: some files are not on their machine yet (copy, conflict) or are not a conversation file. Nothing was deleted.')
        process.exitCode = 1
        return
    }
    await deleteBucket(supabase, BUCKET, objects)
    console.log(`Removed ${objects.length} files and the ${BUCKET} bucket.`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    main(process.argv.slice(2)).catch(err => {
        console.error(err)
        process.exit(1)
    })
}
