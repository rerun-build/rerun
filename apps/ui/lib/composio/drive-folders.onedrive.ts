import { isRecord, type DriveFolder, type DriveFolderHit } from '@rerun/contracts'

import { fileRecordOf, type Execute } from './drive-scope'

// The folders of a OneDrive account, read to choose the ones it is held to (RER-1800): the tree of
// My files one level at a time, and a search by name in the account's own drive.

const LEVEL_MAX = 200
const SEARCH_MAX = 50
const HITS_MAX = 20
const PATH_DEPTH_MAX = 20
// Files and folders come mixed, so a level or a search may need more than one page to show its folders.
const LEVEL_PAGES_MAX = 5
const SEARCH_PAGES_MAX = 3

type Row = { id: string; name: string; parentId?: string; isFolder: boolean; isRoot: boolean; childCount: number }

function rowOf(item: unknown): Row | null {
    if (!isRecord(item) || typeof item.id !== 'string') return null
    const folder = isRecord(item.folder) ? item.folder : null
    const parent = isRecord(item.parentReference) ? item.parentReference : null
    return {
        id: item.id,
        name: typeof item.name === 'string' ? item.name : item.id,
        ...(typeof parent?.id === 'string' ? { parentId: parent.id } : {}),
        isFolder: folder !== null,
        isRoot: 'root' in item,
        childCount: typeof folder?.childCount === 'number' ? folder.childCount : 0,
    }
}

function rowsOf(data: unknown): Row[] {
    const list = isRecord(data) ? Object.values(data).find(value => Array.isArray(value) && value.every(isRecord)) : undefined
    return Array.isArray(list) ? list.flatMap(item => rowOf(item) ?? []) : []
}

async function run(execute: Execute, tool: string, args: Record<string, unknown>): Promise<unknown> {
    const out = await execute(tool, args)
    if (!out.successful) throw new Error(out.error ?? 'OneDrive did not answer')
    return out.data
}

// The folders of a listing or a search, page after page until `enough` of them or no page is left.
async function folderRows(execute: Execute, tool: string, args: Record<string, unknown>, pages: number, enough: number): Promise<Row[]> {
    const folders: Row[] = []
    let pageToken: string | undefined
    for (let page = 0; page < pages && folders.length < enough; page++) {
        const data = await run(execute, tool, pageToken ? { ...args, page_token: pageToken } : args)
        folders.push(...rowsOf(data).filter(row => row.isFolder))
        pageToken = isRecord(data) && typeof data.next_page_token === 'string' && data.next_page_token ? data.next_page_token : undefined
        if (!pageToken) break
    }
    return folders.slice(0, enough)
}

// A folder that holds only files shows its arrow, then nothing: telling it apart would cost a call per folder.
const toFolder = (row: Row): DriveFolder => ({ id: row.id, name: row.name, hasChildren: row.childCount > 0 })

export async function listOneDriveFolders(execute: Execute, parentId: string | null): Promise<DriveFolder[]> {
    const where = parentId ? { folder_item_id: parentId } : { folder_path: '/' }
    const rows = await folderRows(execute, 'ONE_DRIVE_LIST_FOLDER_CHILDREN', { use_me_drive: true, ...where, top: LEVEL_MAX, select: ['id', 'name', 'folder'] }, LEVEL_PAGES_MAX, LEVEL_MAX)
    return rows.sort((a, b) => a.name.localeCompare(b.name)).map(toFolder)
}

// From the first folder under My files down to the hit. A parent the account cannot read ends the path there.
async function pathTo(execute: Execute, row: Row, known: Map<string, Promise<Row | null>>): Promise<{ path: { id: string; name: string }[]; inMyDrive: boolean }> {
    const path = [{ id: row.id, name: row.name }]
    const lookup = (id: string) => {
        let pending = known.get(id)
        if (!pending) {
            pending = execute('ONE_DRIVE_GET_ITEM', { item_id: id, select_fields: ['id', 'name', 'root', 'parentReference'] }).then(out => (out.successful ? rowOf(fileRecordOf(out.data)) : null))
            known.set(id, pending)
        }
        return pending
    }
    let parentId = row.parentId ?? (await lookup(row.id))?.parentId
    let reachedTop = false
    for (let depth = 0; depth < PATH_DEPTH_MAX && parentId; depth++) {
        const parent = await lookup(parentId)
        if (!parent) break
        if (parent.isRoot) {
            reachedTop = true
            break
        }
        path.unshift({ id: parent.id, name: parent.name })
        parentId = parent.parentId
    }
    return { path, inMyDrive: reachedTop }
}

export async function searchOneDriveFolders(execute: Execute, query: string): Promise<DriveFolderHit[]> {
    const rows = await folderRows(execute, 'ONE_DRIVE_SEARCH_ITEMS', { q: query, search_scope: 'root', top: SEARCH_MAX, select: 'id,name,folder,parentReference' }, SEARCH_PAGES_MAX, HITS_MAX)
    const known = new Map<string, Promise<Row | null>>()
    const paths = await Promise.all(rows.map(row => pathTo(execute, row, known)))
    return rows.map((row, index) => ({ folder: toFolder(row), ...paths[index] }))
}
