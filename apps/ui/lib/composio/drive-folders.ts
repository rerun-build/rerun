import { isRecord, type DriveFolder, type DriveFolderHit } from '@rerun/contracts'

import type { ComposioExecuteResult } from './client'

// The folders of a Google Drive account, read to choose the ones it is held to (RER-1616): the tree
// of My Drive one level at a time, and a search by name across everything the account sees.

type Execute = (tool: string, args: Record<string, unknown>) => Promise<ComposioExecuteResult>

const FOLDER = 'application/vnd.google-apps.folder'
const LEVEL_MAX = 200
const HITS_MAX = 20
const PARENTS_PER_QUERY = 40
const PATH_DEPTH_MAX = 20

// `driveId` is set on what sits in a shared drive.
type Row = { id: string; name: string; parents: string[]; driveId?: string }

// A Drive query string literal: a backslash and a quote are escaped, nothing else is special.
function driveQueryLiteral(value: string): string {
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`
}

function rowsOf(data: unknown): Row[] {
    const list = isRecord(data) ? Object.values(data).find(value => Array.isArray(value) && value.every(isRecord)) : undefined
    if (!Array.isArray(list)) return []
    return list.flatMap(item =>
        isRecord(item) && typeof item.id === 'string'
            ? [
                  {
                      id: item.id,
                      name: typeof item.name === 'string' ? item.name : item.id,
                      parents: Array.isArray(item.parents) ? item.parents.filter((id): id is string => typeof id === 'string') : [],
                      ...(typeof item.driveId === 'string' ? { driveId: item.driveId } : {}),
                  },
              ]
            : [],
    )
}

async function find(execute: Execute, q: string, pageSize: number): Promise<Row[]> {
    const out = await execute('GOOGLEDRIVE_FIND_FILE', { q, pageSize, fields: 'files(id,name,parents,driveId)', orderBy: 'name', supportsAllDrives: true, includeItemsFromAllDrives: true })
    if (!out.successful) throw new Error(out.error ?? 'Google Drive did not answer')
    return rowsOf(out.data)
}

const folderQuery = (clause: string) => `mimeType = '${FOLDER}' and trashed = false and ${clause}`

// Which of these folders hold at least one folder, asked a few dozen at a time.
async function withSubfolders(execute: Execute, ids: string[]): Promise<Set<string>> {
    const holding = new Set<string>()
    for (let start = 0; start < ids.length; start += PARENTS_PER_QUERY) {
        const chunk = ids.slice(start, start + PARENTS_PER_QUERY)
        const rows = await find(execute, folderQuery(`(${chunk.map(id => `${driveQueryLiteral(id)} in parents`).join(' or ')})`), 1000)
        for (const row of rows) for (const parent of row.parents) holding.add(parent)
    }
    return holding
}

export async function listDriveFolders(execute: Execute, parentId: string | null): Promise<DriveFolder[]> {
    const rows = await find(execute, folderQuery(`${driveQueryLiteral(parentId ?? 'root')} in parents`), LEVEL_MAX)
    const holding = await withSubfolders(
        execute,
        rows.map(row => row.id),
    )
    return rows.map(row => ({ id: row.id, name: row.name, hasChildren: holding.has(row.id) }))
}

// From the first folder under My Drive (the folder with no parent) down to the hit. A parent the
// account cannot read ends the path there: a folder shared with it starts at itself, and is not in My Drive.
async function pathTo(execute: Execute, row: Row, known: Map<string, Promise<Row | null>>): Promise<{ path: { id: string; name: string }[]; inMyDrive: boolean }> {
    const path = [{ id: row.id, name: row.name }]
    let parents = row.parents
    let reachedTop = false
    for (let depth = 0; depth < PATH_DEPTH_MAX && parents.length > 0; depth++) {
        const id = parents[0]
        let pending = known.get(id)
        if (!pending) {
            pending = execute('GOOGLEDRIVE_GET_FILE_METADATA', { fileId: id, fields: 'id,name,parents', supportsAllDrives: true }).then(out => (out.successful ? (rowsOf({ files: [out.data] })[0] ?? null) : null))
            known.set(id, pending)
        }
        const parent = await pending
        if (!parent) break
        if (parent.parents.length === 0) {
            reachedTop = true
            break
        }
        path.unshift({ id: parent.id, name: parent.name })
        parents = parent.parents
    }
    // The top of a shared drive has no parent either.
    return { path, inMyDrive: reachedTop && !row.driveId }
}

export async function searchDriveFolders(execute: Execute, query: string): Promise<DriveFolderHit[]> {
    const rows = await find(execute, folderQuery(`name contains ${driveQueryLiteral(query)}`), HITS_MAX)
    const known = new Map<string, Promise<Row | null>>()
    const [holding, paths] = await Promise.all([withSubfolders(execute, rows.map(row => row.id)), Promise.all(rows.map(row => pathTo(execute, row, known)))])
    return rows.map((row, index) => ({ folder: { id: row.id, name: row.name, hasChildren: holding.has(row.id) }, ...paths[index] }))
}
