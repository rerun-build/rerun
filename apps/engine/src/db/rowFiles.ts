import { randomUUID } from 'node:crypto'
import { posix } from 'node:path'
import type { Client } from '@libsql/client'
import { ROW_FILES_DIR, type RowFile, type RowFileCreate, type RowFileStatus, type RowFileUpdate, type RowFileUpload } from '@rerun/contracts'
import { remove, stat } from '../files/store.js'
import { requireRow, withBusyRetry } from './sqlStore.js'

export const ROW_FILES_TABLE = '_rerun_row_files'

// Created on the first write, like `_rerun_views`: most databases never get a file on a row. The
// defaults let a coworker ask for a piece with a bare INSERT of table_name, row_key and label.
const ROW_FILES_DDL = [
    `CREATE TABLE IF NOT EXISTS ${ROW_FILES_TABLE} (
        id TEXT PRIMARY KEY DEFAULT (lower(hex(randomblob(8)))),
        table_name TEXT NOT NULL,
        row_key TEXT NOT NULL,
        label TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'received', 'verified')),
        path TEXT,
        file_name TEXT,
        size INTEGER,
        mime TEXT,
        requested_by TEXT,
        uploaded_by_id TEXT,
        uploaded_by_name TEXT,
        uploaded_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CHECK (status = 'requested' OR path IS NOT NULL)
    )`,
    `CREATE INDEX IF NOT EXISTS ${ROW_FILES_TABLE}_row ON ${ROW_FILES_TABLE} (table_name, row_key)`,
]

const MISSING_TABLE = /no such table/i

const COLUMNS = 'id, table_name, row_key, label, status, path, file_name, size, mime, requested_by, uploaded_by_id, uploaded_by_name, uploaded_at, created_at, updated_at'

type RowFileRecord = { [K in 'id' | 'table_name' | 'row_key' | 'label' | 'status' | 'created_at' | 'updated_at']: string } & {
    [K in 'path' | 'file_name' | 'mime' | 'requested_by' | 'uploaded_by_id' | 'uploaded_by_name' | 'uploaded_at']: string | null
} & { size: number | null }

export class RowFileError extends Error {}

async function ensureTable(client: Client): Promise<void> {
    for (const sql of ROW_FILES_DDL) await withBusyRetry(() => client.execute(sql))
}

async function select(client: Client, where: string, args: (string | number)[]): Promise<RowFileRecord[]> {
    try {
        const rs = await client.execute({ sql: `SELECT ${COLUMNS} FROM ${ROW_FILES_TABLE} WHERE ${where} ORDER BY created_at, rowid`, args })
        return rs.rows as unknown as RowFileRecord[]
    } catch (e) {
        if (MISSING_TABLE.test((e as Error).message ?? '')) return []
        throw e
    }
}

function toRowFile(record: RowFileRecord): RowFile {
    const file = record.path ? { path: record.path, name: record.file_name ?? record.path.split('/').pop()!, size: Number(record.size ?? 0), mime: record.mime ?? '' } : null
    return {
        id: record.id,
        table: record.table_name,
        rowKey: record.row_key,
        label: record.label,
        status: record.status as RowFileStatus,
        file,
        requestedBy: record.requested_by,
        uploadedBy: record.uploaded_by_id ? { id: record.uploaded_by_id, name: record.uploaded_by_name ?? '' } : null,
        uploadedAt: record.uploaded_at,
        createdAt: record.created_at,
        updatedAt: record.updated_at,
    }
}

/** The folder a row's files go to, relative to the files next to its database. */
export function rowFilesDir(table: string, rowKey: string): string {
    return `${ROW_FILES_DIR}/${table}/${rowKey}`
}

// The bytes travel through the files routes first; a piece only points at what landed in the row's
// own folder, so a piece can never expose a file the member could not already reach.
// `row-files/t/1/../../notes/x` passes a prefix test, so only a path already in its plain form is compared.
async function checkUpload(filesRoot: string, table: string, rowKey: string, upload: RowFileUpload): Promise<void> {
    const plain = posix.normalize(upload.path) === upload.path && !upload.path.split('/').includes('..')
    if (!plain || !upload.path.startsWith(`${rowFilesDir(table, rowKey)}/`)) throw new RowFileError(`A file of this row must be under ${rowFilesDir(table, rowKey)}/`)
    const entry = await stat(filesRoot, upload.path).catch(() => null)
    if (entry?.type !== 'file') throw new RowFileError(`File not found: ${upload.path}`)
}

async function readOne(client: Client, table: string, id: string): Promise<RowFileRecord> {
    const [record] = await select(client, 'table_name = ? AND id = ?', [table, id])
    if (!record) throw new RowFileError('File not found.')
    return record
}

export async function listRowFiles(client: Client, table: string, rowKey: string): Promise<RowFile[]> {
    return (await select(client, 'table_name = ? AND row_key = ?', [table, rowKey])).map(toRowFile)
}

export async function createRowFile(client: Client, table: string, rowKey: string, input: RowFileCreate, filesRoot: string, hidden: string[]): Promise<RowFile> {
    await requireRow(client, table, rowKey, hidden)
    if (input.file) await checkUpload(filesRoot, table, rowKey, input.file)
    await ensureTable(client)
    const id = randomUUID()
    const now = new Date().toISOString()
    const file = input.file
    const label = input.label ?? file!.name.replace(/\.[^.]+$/, '')
    await withBusyRetry(() =>
        client.execute({
            sql: `INSERT INTO ${ROW_FILES_TABLE} (${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            args: [
                id,
                table,
                rowKey,
                label,
                file ? 'received' : 'requested',
                file?.path ?? null,
                file?.name ?? null,
                file?.size ?? null,
                file?.mime ?? null,
                file ? null : input.by.name,
                file ? input.by.id : null,
                file ? input.by.name : null,
                file ? now : null,
                now,
                now,
            ],
        })
    )
    return toRowFile(await readOne(client, table, id))
}

/** Returns the piece once changed, and the file it no longer points at, for the caller to delete. */
export async function updateRowFile(client: Client, table: string, id: string, input: RowFileUpdate, filesRoot: string): Promise<{ file: RowFile; replaced: string | null }> {
    const record = await readOne(client, table, id)
    const now = new Date().toISOString()
    const upload = input.file
    if (upload) {
        await checkUpload(filesRoot, table, record.row_key, upload)
        const status = input.status ?? 'received'
        await withBusyRetry(() =>
            client.execute({
                sql: `UPDATE ${ROW_FILES_TABLE} SET status = ?, path = ?, file_name = ?, size = ?, mime = ?, uploaded_by_id = ?, uploaded_by_name = ?, uploaded_at = ?, updated_at = ? WHERE id = ?`,
                args: [status, upload.path, upload.name, upload.size, upload.mime, input.by.id, input.by.name, now, now, id],
            })
        )
        const replaced = record.path && record.path !== upload.path ? record.path : null
        return { file: toRowFile(await readOne(client, table, id)), replaced }
    }
    if (input.status !== 'requested' && !record.path) throw new RowFileError('A piece needs its file before it is received or verified.')
    await withBusyRetry(() => client.execute({ sql: `UPDATE ${ROW_FILES_TABLE} SET status = ?, updated_at = ? WHERE id = ?`, args: [input.status!, now, id] }))
    return { file: toRowFile(await readOne(client, table, id)), replaced: null }
}

/** Forgets a piece and returns the path of its file, if it had one. */
export async function deleteRowFile(client: Client, table: string, id: string): Promise<string | null> {
    const record = await readOne(client, table, id)
    await withBusyRetry(() => client.execute({ sql: `DELETE FROM ${ROW_FILES_TABLE} WHERE id = ?`, args: [id] }))
    return record.path
}

/** Forgets the pieces of some rows of a table, or of the whole table, and returns the paths of their files. */
export async function deleteRowFilesOf(client: Client, table: string, rowKeys?: (string | number)[]): Promise<string[]> {
    if (rowKeys?.length === 0) return []
    const keys = rowKeys?.map(String)
    const where = keys ? `table_name = ? AND row_key IN (${keys.map(() => '?').join(', ')})` : 'table_name = ?'
    const args = [table, ...(keys ?? [])]
    const records = await select(client, where, args)
    if (records.length === 0) return []
    await withBusyRetry(() => client.execute({ sql: `DELETE FROM ${ROW_FILES_TABLE} WHERE ${where}`, args }))
    return records.flatMap(record => (record.path ? [record.path] : []))
}

// A coworker deletes rows and drops tables in plain SQL, and SQLite hands a freed rowid to the next
// insert: a piece left behind would show up on a new row as if it were its own. Never throws.
export async function sweepOrphanRowFiles(client: Client, filesRoot: string): Promise<void> {
    try {
        const rs = await client.execute(`SELECT DISTINCT table_name FROM ${ROW_FILES_TABLE}`)
        const paths: string[] = []
        for (const table of rs.rows.map(row => String(row.table_name))) {
            const def = await client.execute({ sql: "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?", args: [table] })
            const sql = def.rows[0]?.sql
            const rowsLeft = typeof sql === 'string' && !/without\s+rowid/i.test(sql)
            const where = rowsLeft ? `table_name = ? AND row_key NOT IN (SELECT CAST(rowid AS TEXT) FROM "${table.replace(/"/g, '""')}")` : 'table_name = ?'
            const orphans = await select(client, where, [table])
            if (orphans.length === 0) continue
            await withBusyRetry(() => client.execute({ sql: `DELETE FROM ${ROW_FILES_TABLE} WHERE id IN (${orphans.map(() => '?').join(', ')})`, args: orphans.map(o => o.id) }))
            paths.push(...orphans.flatMap(o => (o.path ? [o.path] : [])))
        }
        await removeRowFileBytes(filesRoot, paths)
    } catch {}
}

/** Deletes files a piece no longer points at. A file already gone is not an error. */
export async function removeRowFileBytes(filesRoot: string, paths: string[]): Promise<void> {
    for (const path of paths) await remove(filesRoot, path).catch(() => {})
}

/** What a coworker reads under its schema once members have put files on rows. */
export async function rowFilesNote(client: Client, filesFolder: string): Promise<string> {
    let count = 0
    try {
        const rs = await client.execute(`SELECT COUNT(*) AS n FROM ${ROW_FILES_TABLE}`)
        count = Number(rs.rows[0]?.n ?? 0)
    } catch {
        return ''
    }
    if (count === 0) return ''
    return `${ROW_FILES_TABLE}(id, table_name, row_key, label, status, path, file_name, size, mime, requested_by, uploaded_by_name, uploaded_at) holds the files members attach to a row (${count} now): row_key is the rowid of the row in table_name, status is requested (no file yet), received or verified, and path is relative to ${filesFolder}. Use the verified ones when you work on that row. To ask the members for a piece, INSERT table_name, row_key, label and requested_by (your name); leave status and path to them.`
}
