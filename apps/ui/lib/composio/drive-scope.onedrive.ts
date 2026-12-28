import { isRecord } from '@rerun/contracts'

import { fileRecordOf, isNotFound, placesOf, trimmedText, type DriveScopeProvider, type Execute, type FileFacts, type Place, type ToolRule } from './drive-scope'

// How a OneDrive account held to some folders is checked (RER-1800). The folders are chosen in the
// account's own drive: a call on a SharePoint site, a group or another person's drive is refused, and so
// is whatever reaches past the tree by nature (sharing links, what others shared, the recycle bin).

const driveOf = (args: Record<string, unknown>): string | undefined => trimmedText(args.drive_id)[0] ?? trimmedText(args.driveId)[0]

// A call that names a file by its path is refused: only an id is checked.
const onItem = (key: string, pathKeys: string[] = []): ToolRule => ({
    kind: 'targets',
    targets: args => ({ files: pathKeys.some(path => trimmedText(args[path]).length > 0) ? [] : placesOf(trimmedText(args[key]), driveOf(args)), needsFile: true, into: [] }),
})

// The aliases Composio's schemas give the name of what is created.
const NAME_KEYS = ['name', 'file_name', 'folder_name']

const placedInto = (key: string): ToolRule => ({ kind: 'placed', key, nameKeys: NAME_KEYS, drive: driveOf })

const reference = (value: unknown): { id?: string; driveId?: string } => (isRecord(value) ? { id: trimmedText(value.id)[0], driveId: trimmedText(value.driveId)[0] } : {})

// Read off Composio's own input schemas of the one_drive toolkit (`drive-scope.onedrive.tools.json`).
export const ONEDRIVE_TOOL_RULES: Record<string, ToolRule> = {
    ONE_DRIVE_SEARCH_ITEMS: { kind: 'search' },
    ONE_DRIVE_LIST_FOLDER_CHILDREN: { kind: 'search' },
    ONE_DRIVE_GET_ITEM_BY_PATH: { kind: 'search' },
    ONE_DRIVE_GET_ITEM: onItem('item_id'),
    ONE_DRIVE_DOWNLOAD_FILE: onItem('item_id'),
    ONE_DRIVE_DOWNLOAD_ITEM_AS_FORMAT: onItem('item_id', ['path_and_filename']),
    ONE_DRIVE_GET_DOCUMENT_COMMENTS: onItem('item_id'),
    ONE_DRIVE_UPDATE_FILE_CONTENT: onItem('item_id'),
    ONE_DRIVE_GET_ITEM_VERSIONS: onItem('item_id'),
    ONE_DRIVE_DELETE_ITEM: onItem('item_id'),
    ONE_DRIVE_CREATE_LINK: onItem('item_id'),
    ONE_DRIVE_INVITE_USER_TO_ITEM: onItem('item_id'),
    ONE_DRIVE_GET_ITEM_PERMISSIONS: onItem('item_id', ['item_path']),
    ONE_DRIVE_DELETE_ITEM_PERMISSION: onItem('item_id'),
    ONE_DRIVE_MOVE_ITEM: {
        kind: 'targets',
        targets: args => {
            const parent = reference(args.parentReference)
            return { files: placesOf(trimmedText(args.itemId), driveOf(args)), needsFile: true, into: placesOf(parent.id ? [parent.id] : [], parent.driveId ?? driveOf(args)), needsInto: true }
        },
    },
    // Without `parent_reference`, the copy lands beside the original; given, it needs the folder's id.
    ONE_DRIVE_COPY_ITEM: {
        kind: 'targets',
        targets: args => {
            const parent = reference(args.parent_reference)
            return { files: placesOf(trimmedText(args.item_id), driveOf(args)), needsFile: true, into: placesOf(parent.id ? [parent.id] : [], parent.driveId ?? driveOf(args)), needsInto: args.parent_reference !== undefined }
        },
    },
    ONE_DRIVE_UPDATE_DRIVE_ITEM_METADATA: {
        kind: 'targets',
        targets: args => ({
            files: placesOf(trimmedText(args.item_id), driveOf(args)),
            needsFile: true,
            into: placesOf(trimmedText(args.parent_reference_id), trimmedText(args.parent_reference_drive_id)[0] ?? driveOf(args)),
            needsInto: trimmedText(args.parent_reference_drive_id).length > 0,
        }),
    },
    ONE_DRIVE_ONEDRIVE_CREATE_FOLDER: placedInto('parent_folder'),
    ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE: placedInto('folder'),
    ONE_DRIVE_ONEDRIVE_UPLOAD_FILE: placedInto('folder'),
    ONE_DRIVE_GET_ROOT: { kind: 'refused' },
    ONE_DRIVE_LIST_DRIVES: { kind: 'refused' },
    ONE_DRIVE_GET_DRIVE_ITEM_BY_SHARING_URL: { kind: 'refused' },
    ONE_DRIVE_LIST_ONEDRIVE_SHARED_ITEMS: { kind: 'refused' },
    // A file deleted outside the folders would come back into them.
    ONE_DRIVE_RESTORE_DRIVE_ITEM: { kind: 'refused' },
}

const SEARCH_PAGE_MAX = 100
const LOOKUP_FIELDS = ['id', 'name', 'folder', 'root', 'parentReference', 'remoteItem']
// What a search or a listing must return of each item for the hub to place it without asking again.
const PLACING_FIELDS = ['parentReference', 'remoteItem']

function factsOf(item: Record<string, unknown>): FileFacts {
    const parent = isRecord(item.parentReference) ? item.parentReference : null
    const remote = isRecord(item.remoteItem) && typeof item.remoteItem.id === 'string' ? item.remoteItem : null
    const remoteDrive = remote && isRecord(remote.parentReference) ? trimmedText(remote.parentReference.driveId)[0] : undefined
    const parents: Place[] = parent && typeof parent.id === 'string' ? placesOf([parent.id], trimmedText(parent.driveId)[0]) : []
    return { parents, alias: remote ? placesOf([remote.id as string], remoteDrive)[0] : undefined }
}

async function getItem(execute: Execute, args: Record<string, unknown>, tool = 'ONE_DRIVE_GET_ITEM'): Promise<Record<string, unknown> | null> {
    const out = await execute(tool, { ...args, select_fields: LOOKUP_FIELDS })
    if (out.successful) return fileRecordOf(out.data)
    if (isNotFound(out)) return null
    // Thrown to the proxy, which tells a lost connection from an outage as for any call.
    throw new Error(out.error || 'OneDrive could not tell where that item is')
}

const withDrive = (drive: string | undefined) => (drive ? { drive_id: drive } : {})

// A folder as a path from the top of its drive, which Composio never mistakes for a name to create:
// `parentReference.path` reads `/drive/root:/A%20B` (or `/drives/<id>/root:`), its name follows.
function pathOf(folder: Record<string, unknown>): string | null {
    const parent = isRecord(folder.parentReference) ? folder.parentReference : null
    const marker = typeof parent?.path === 'string' ? parent.path.indexOf('root:') : -1
    if (!parent || marker < 0 || typeof folder.name !== 'string') return null
    try {
        return `${decodeURIComponent((parent.path as string).slice(marker + 'root:'.length))}/${folder.name}`
    } catch {
        return null
    }
}

function withFields(select: unknown, fields: string[]): unknown {
    if (Array.isArray(select)) return [...select, ...fields.filter(field => !select.includes(field))]
    if (typeof select !== 'string' || !select.trim()) return select
    const asked = select.split(',').map(field => field.trim())
    return [select, ...fields.filter(field => !asked.includes(field))].join(',')
}

export const ONEDRIVE_SCOPE: DriveScopeProvider = {
    name: 'OneDrive',
    rules: ONEDRIVE_TOOL_RULES,
    lookup: async (execute, place) => {
        const item = await getItem(execute, { item_id: place.id, ...withDrive(place.drive) })
        return item ? factsOf(item) : null
    },
    placing: item => (isRecord(item.parentReference) ? factsOf(item) : null),
    scopeArgs: (tool, args) => {
        // `search_scope: 'drive'` adds what others shared, which is never in the chosen folders.
        if (tool === 'ONE_DRIVE_SEARCH_ITEMS') return { ...args, top: Math.min(Number(args.top) || SEARCH_PAGE_MAX, SEARCH_PAGE_MAX), search_scope: 'root', ...('select' in args ? { select: withFields(args.select, PLACING_FIELDS) } : {}) }
        if (tool === 'ONE_DRIVE_LIST_FOLDER_CHILDREN' && 'select' in args) return { ...args, select: withFields(args.select, PLACING_FIELDS) }
        return args
    },
    elsewhere: args => {
        if (['site_id', 'siteId', 'group_id', 'groupId'].some(key => trimmedText(args[key]).length > 0)) return true
        return ['user_id', 'userId'].some(key => trimmedText(args[key]).some(user => user.toLowerCase() !== 'me'))
    },
    // A path starts with `/`; anything else is taken for an id. A folder that does not exist yet (an
    // upload would create it) is not found, so nothing is written where nobody chose.
    resolveFolder: async (execute, value, drive) => {
        const folder = value.startsWith('/') ? await getItem(execute, { item_path: value.replace(/^\/+/, ''), ...withDrive(drive) }, 'ONE_DRIVE_GET_ITEM_BY_PATH') : await getItem(execute, { item_id: value, ...withDrive(drive) })
        if (!folder || !isRecord(folder.folder) || 'root' in folder) return null
        const path = pathOf(folder)
        if (!path) return null
        const parent = isRecord(folder.parentReference) ? folder.parentReference : null
        return { place: placesOf([folder.id as string], trimmedText(parent?.driveId)[0] ?? drive)[0], argument: path }
    },
}
