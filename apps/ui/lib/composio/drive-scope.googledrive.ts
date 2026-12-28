import { isRecord } from '@rerun/contracts'

import { fileRecordOf, isNotFound, placesOf, trimmedText, type DriveScopeProvider, type FileFacts, type ToolRule } from './drive-scope'

// How a Google Drive account held to some folders is checked (RER-1616).

const commaList = (value: unknown): string[] => (typeof value === 'string' ? value.split(',').map(part => part.trim()).filter(Boolean) : [])
const list = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap(trimmedText) : trimmedText(value))

const onFile = (key: string): ToolRule => ({ kind: 'targets', targets: args => ({ files: placesOf(trimmedText(args[key])), needsFile: true, into: [] }) })
const intoFolder = (key: string): ToolRule => ({ kind: 'targets', targets: args => ({ files: [], into: placesOf(trimmedText(args[key])), needsInto: true }) })

// Read off Composio's own input schemas of the googledrive toolkit (`drive-scope.tools.json`).
export const DRIVE_TOOL_RULES: Record<string, ToolRule> = {
    GOOGLEDRIVE_FIND_FILE: { kind: 'search' },
    GOOGLEDRIVE_FIND_FOLDER: { kind: 'search' },
    GOOGLEDRIVE_GET_FILE_METADATA: onFile('fileId'),
    GOOGLEDRIVE_DOWNLOAD_FILE: onFile('fileId'),
    GOOGLEDRIVE_EXPORT_GOOGLE_WORKSPACE_FILE: onFile('fileId'),
    GOOGLEDRIVE_EDIT_FILE: onFile('file_id'),
    GOOGLEDRIVE_TRASH_FILE: onFile('file_id'),
    GOOGLEDRIVE_LIST_PERMISSIONS: onFile('fileId'),
    GOOGLEDRIVE_CREATE_PERMISSION: onFile('file_id'),
    GOOGLEDRIVE_DELETE_PERMISSION: onFile('file_id'),
    GOOGLEDRIVE_CREATE_FILE_FROM_TEXT: intoFolder('parent_id'),
    GOOGLEDRIVE_CREATE_FOLDER: intoFolder('parent_id'),
    GOOGLEDRIVE_UPLOAD_FILE: intoFolder('folder_to_upload_to'),
    GOOGLEDRIVE_UPLOAD_FROM_URL: intoFolder('parent_folder_id'),
    // Taken out of its folders without a new one in the scope, a file would leave it.
    GOOGLEDRIVE_MOVE_FILE: { kind: 'targets', targets: args => ({ files: placesOf(trimmedText(args.file_id)), needsFile: true, into: placesOf(commaList(args.add_parents)), needsInto: true }) },
    GOOGLEDRIVE_UPDATE_FILE_PUT: { kind: 'targets', targets: args => ({ files: placesOf(trimmedText(args.fileId)), needsFile: true, into: placesOf(commaList(args.add_parents)), needsInto: commaList(args.remove_parents).length > 0 }) },
    // Without `parents`, the copy lands beside the original.
    GOOGLEDRIVE_COPY_FILE_ADVANCED: { kind: 'targets', targets: args => ({ files: placesOf(trimmedText(args.fileId)), needsFile: true, into: placesOf(list(args.parents)) }) },
    GOOGLEDRIVE_LIST_SHARED_DRIVES: { kind: 'refused' },
}

const SHORTCUT = 'application/vnd.google-apps.shortcut'
const SEARCH_PAGE_MAX = 100
// What a search must return of each file for the hub to place it without asking Google again.
const PLACING_FIELDS = ['parents', 'mimeType', 'shortcutDetails']

function factsOf(data: unknown): FileFacts | null {
    const record = fileRecordOf(data)
    if (!record) return null
    const details = isRecord(record.shortcutDetails) ? record.shortcutDetails : null
    const alias = record.mimeType === SHORTCUT && typeof details?.targetId === 'string' ? { id: details.targetId } : undefined
    return { parents: placesOf(Array.isArray(record.parents) ? record.parents.filter((id): id is string => typeof id === 'string') : []), alias }
}

// Each file a search returns asks for what places it, so it is not looked up again.
function withPlacingFields(fields: unknown): unknown {
    if (typeof fields !== 'string') return fields
    const open = fields.indexOf('files(')
    const close = open < 0 ? -1 : fields.indexOf(')', open + 'files('.length)
    if (close < 0) return fields
    const inner = fields.slice(open + 'files('.length, close)
    const asked = inner.split(',').map(field => field.trim())
    const listed = [inner, ...PLACING_FIELDS.filter(field => !asked.includes(field))].filter(Boolean).join(',')
    return `${fields.slice(0, open)}files(${listed})${fields.slice(close + 1)}`
}

export const GOOGLE_DRIVE_SCOPE: DriveScopeProvider = {
    name: 'Google Drive',
    rules: DRIVE_TOOL_RULES,
    lookup: async (execute, place) => {
        const out = await execute('GOOGLEDRIVE_GET_FILE_METADATA', { fileId: place.id, fields: 'id,parents,mimeType,shortcutDetails', supportsAllDrives: true })
        if (out.successful) return factsOf(out.data)
        if (isNotFound(out)) return null
        // Thrown to the proxy, which tells a lost connection from an outage as for any call.
        throw new Error(out.error || 'Google Drive could not tell where that file is')
    },
    placing: item => (Array.isArray(item.parents) ? factsOf(item) : null),
    // A search returns one bounded page, so the files it finds can each be placed.
    scopeArgs: (tool, args) => {
        if (tool === 'GOOGLEDRIVE_FIND_FILE') {
            const bounded = { ...args, pageSize: Math.min(Number(args.pageSize) || SEARCH_PAGE_MAX, SEARCH_PAGE_MAX) }
            return 'fields' in args ? { ...bounded, fields: withPlacingFields(args.fields) } : bounded
        }
        if (tool === 'GOOGLEDRIVE_FIND_FOLDER') return { ...args, page_size: Math.min(Number(args.page_size) || SEARCH_PAGE_MAX, SEARCH_PAGE_MAX) }
        return args
    },
}
