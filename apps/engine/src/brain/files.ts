import type { Client } from '@libsql/client'
import { existsSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join, posix, relative, sep } from 'node:path'
import { brainFolderAncestors, brainRoutineAuthor, normalizeBrainTags, parseBrainAuthor, type BrainFileMeta, type BrainFilesMetaWrite } from '@rerun/contracts'
import { sharedDir } from '../config/paths.js'
import { getBrainDb } from '../db/brainDb.js'
import { walkFiles } from '../files/store.js'
import { isPathGone } from '../lib/errors.js'
import { nowIso } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { agentSpaceId } from './boxes.js'
import { parseTags } from './pages.js'

// The shared folder is the Brain's files: brain_files only says how each one is filed (tags, who
// added it, its Box), keyed by its path in the folder.

// A path that climbs out of the shared folder, or names the folder itself, is no path of it: ''.
function sharedRelativePath(path: string): string {
    const rel = posix.normalize(path.replaceAll('\\', '/')).replace(/^(\.\/|\/)+/, '').replace(/\/+$/, '')
    return rel === '.' || rel === '..' || rel.startsWith('../') ? '' : rel
}

// An import files its paths before their bytes land, so a row with no file yet may be an upload in
// flight. Only one that stayed empty a whole day is forgotten.
const ORPHAN_GRACE_MS = 24 * 60 * 60_000

const underClause = 'path = ? OR substr(path, 1, length(?) + 1) = ? || \'/\''

function toMeta(row: Record<string, unknown>, kind: BrainFileMeta['kind']): BrainFileMeta {
    return {
        path: String(row.path),
        kind,
        tags: parseTags(row.tags_json),
        createdBy: row.created_by == null ? null : String(row.created_by),
        spaceId: row.space_id == null ? null : String(row.space_id),
        createdAt: String(row.created_at),
    }
}

export async function listFileMeta(): Promise<BrainFileMeta[]> {
    const client = await getBrainDb()
    const rs = await client.execute('SELECT path, tags_json, created_by, space_id, created_at FROM brain_files ORDER BY path')
    const root = sharedDir()
    const kinds = await Promise.all(rs.rows.map(row => stat(join(root, String(row.path))).then(info => (info.isDirectory() ? 'dir' : 'file') as BrainFileMeta['kind'], () => null)))
    const present = rs.rows.flatMap((row, index) => {
        const kind = kinds[index]
        return kind ? [toMeta(row, kind)] : []
    })
    const orphans = rs.rows.filter((row, index) => !kinds[index] && Date.now() - Date.parse(String(row.created_at)) > ORPHAN_GRACE_MS).map(row => String(row.path))
    if (orphans.length) await client.batch(orphans.map(path => ({ sql: 'DELETE FROM brain_files WHERE path = ?', args: [path] })), 'write')
    return present
}

export async function setFileMeta({ paths, tags, spaceId, author }: BrainFilesMetaWrite): Promise<void> {
    const client = await getBrainDb()
    const tagsJson = tags === undefined ? null : JSON.stringify(normalizeBrainTags(tags))
    const createdAt = nowIso()
    const filed = [...new Set(paths.map(sharedRelativePath).filter(Boolean))]
    if (!filed.length) return
    await client.batch(
        filed.map(path => ({
            sql: `INSERT INTO brain_files(path, tags_json, created_by, space_id, created_at) VALUES (?, COALESCE(?, '[]'), ?, ?, ?)
                  ON CONFLICT(path) DO UPDATE SET
                      tags_json = COALESCE(?, brain_files.tags_json),
                      space_id = CASE WHEN ? THEN excluded.space_id ELSE brain_files.space_id END,
                      created_by = COALESCE(brain_files.created_by, excluded.created_by)`,
            args: [path, tagsJson, author ?? null, spaceId ?? null, createdAt, tagsJson, spaceId === undefined ? 0 : 1],
        })),
        'write'
    )
}

// A file that lands in the shared folder is filed once, the first time it is seen: under the folder
// it lands in when that folder is filed (its Box and tags, as the Brain already showed it), under the
// Box it is given otherwise. A file that is already filed keeps what it had.
const FILE_IF_UNFILED_SQL = 'INSERT OR IGNORE INTO brain_files(path, tags_json, created_by, space_id, created_at) VALUES (?, ?, ?, ?, ?)'

type FolderFiling = { tagsJson: string; spaceId: string | null; createdBy: string | null }

async function filedFolders(client: Client, paths: string[]): Promise<Map<string, FolderFiling>> {
    const folders = [...new Set(paths.flatMap(brainFolderAncestors))]
    if (!folders.length) return new Map()
    const rs = await client.execute({ sql: `SELECT path, tags_json, space_id, created_by FROM brain_files WHERE path IN (${folders.map(() => '?').join(', ')})`, args: folders })
    return new Map(
        rs.rows.map(row => [
            String(row.path),
            { tagsJson: String(row.tags_json), spaceId: row.space_id == null ? null : String(row.space_id), createdBy: row.created_by == null ? null : String(row.created_by) },
        ])
    )
}

async function fileIfUnfiled(paths: string[], author: string | null, spaceId: string | null): Promise<void> {
    if (!paths.length) return
    const client = await getBrainDb()
    const folders = await filedFolders(client, paths)
    const createdAt = nowIso()
    await client.batch(
        paths.map(path => {
            const folder = brainFolderAncestors(path).reverse().map(ancestor => folders.get(ancestor)).find(Boolean)
            return { sql: FILE_IF_UNFILED_SQL, args: [path, folder?.tagsJson ?? '[]', author ?? folder?.createdBy ?? null, folder ? folder.spaceId : spaceId, createdAt] }
        }),
        'write'
    )
}

// A coworker that writes a file into the shared folder becomes its author.
export async function recordFileCreated(path: string, author: string, spaceId: string | null): Promise<void> {
    const rel = sharedRelativePath(path)
    if (rel) await fileIfUnfiled([rel], author, spaceId)
}

// A file a person sends through the hub takes the author of the folder it lands in, or none, so that
// no run that ends meanwhile takes it for its own. The bytes already landed: a filing that fails is
// logged rather than failing the upload.
export async function recordFileSent(path: string): Promise<void> {
    const rel = sharedRelativePath(path)
    if (!rel) return
    await fileIfUnfiled([rel], null, null).catch(err => logger.warn({ err, path }, 'sent file not filed in the brain'))
}

// What a coworker writes during a routine is the routine's.
export function fileAuthorOf(agentName: string, routine?: string): string {
    return routine ? brainRoutineAuthor(agentName, routine) : `agent:${agentName}`
}

const SCAN_MAX_FILES = 10_000

// A file copied with its date kept (`cp -p`, `tar x`, `unzip`, `wget`) has an old mtime but a new
// birth time. Where the disk keeps no birth time it reads 0, and the mtime alone decides.
const changedSince = (sinceMs: number) => (path: string) =>
    stat(path).then(
        info => Math.max(info.mtimeMs, info.birthtimeMs) >= sinceMs,
        (err: unknown) => {
            if (isPathGone(err)) return false
            throw err
        }
    )

async function filesChangedSince(root: string, sinceMs: number): Promise<string[]> {
    const files: string[] = []
    await walkFiles(root, files, SCAN_MAX_FILES, { skipHidden: true, keep: changedSince(sinceMs) })
    if (files.length >= SCAN_MAX_FILES) logger.warn({ limit: SCAN_MAX_FILES }, 'too many files changed by the run, the rest is not filed in the brain')
    return files.map(path => relative(root, path).split(sep).join('/'))
}

// Only shared_write is seen as it writes: the shell, a CLI's own tools and a script write by path. So
// once a run or a script is over, the files changed since it started that nobody filed are its own.
// Two runs at once on the same unfiled file: the first to end takes it.
async function fileWritesSince(sinceMs: number, author: string, spaceId: string | null): Promise<void> {
    const root = sharedDir()
    if (!existsSync(root)) return
    await fileIfUnfiled(await filesChangedSince(root, sinceMs), author, spaceId)
}

// The filing never fails what wrote the files: they already landed.
export async function fileRunWrites({ agentId, author, sinceMs }: { agentId: string; author: string; sinceMs: number }): Promise<void> {
    try {
        await fileWritesSince(sinceMs, author, await agentSpaceId(agentId))
    } catch (err) {
        logger.warn({ err, agent: agentId }, 'files of the run not filed in the brain')
    }
}

export async function moveFileMeta(from: string, to: string): Promise<void> {
    const source = sharedRelativePath(from)
    const target = sharedRelativePath(to)
    if (!source || !target || source === target) return
    const client = await getBrainDb()
    await client.execute({
        sql: `UPDATE OR REPLACE brain_files SET path = ? || substr(path, length(?) + 1) WHERE ${underClause}`,
        args: [target, source, source, source, source],
    })
}

export async function removeFileMeta(path: string): Promise<void> {
    const rel = sharedRelativePath(path)
    if (!rel) return
    const client = await getBrainDb()
    await client.execute({ sql: `DELETE FROM brain_files WHERE ${underClause}`, args: [rel, rel, rel] })
}

// The routines of a renamed coworker follow it too.
export async function reattributeFiles(fromAuthor: string, toAuthor: string): Promise<void> {
    const client = await getBrainDb()
    const from = parseBrainAuthor(fromAuthor)
    const to = parseBrainAuthor(toAuthor)
    const routines = from.kind === 'agent' && to.kind === 'agent' ? { from: `routine:${from.handle}:`, to: `routine:${to.handle}:` } : null
    await client.batch(
        [
            { sql: 'UPDATE brain_files SET created_by = ? WHERE created_by = ?', args: [toAuthor, fromAuthor] },
            ...(routines ? [{ sql: 'UPDATE brain_files SET created_by = ? || substr(created_by, length(?) + 1) WHERE substr(created_by, 1, length(?)) = ?', args: [routines.to, routines.from, routines.from, routines.from] }] : []),
        ],
        'write'
    )
}

export const sharedFileMetaHooks = { written: recordFileSent, moved: moveFileMeta, removed: removeFileMeta }
