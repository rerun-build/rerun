import { isRecord, type DriveFolderPicks } from '@rerun/contracts'

import type { ComposioExecuteResult } from './client'

// A Google Drive account of the Vault held to some folders (RER-1616): the hub refuses, before Google
// is called, any tool whose file or destination is not in a chosen folder or under one, and keeps out
// of a search whatever lies elsewhere. A tool this table does not know is refused: a tool Composio adds
// later reaches nothing until it is read and listed here.

type Execute = (tool: string, args: Record<string, unknown>) => Promise<ComposioExecuteResult>

export type DriveScopeCall = { picks: DriveFolderPicks; execute: Execute; userId: string }

type Targets = {
    // Files or folders the call reads or changes; each must be in the scope.
    files: string[]
    // A call on a file that names none is refused: a parameter Composio renamed would pass unchecked.
    needsFile?: boolean
    // Folders the call writes into; each must be in the scope, and a call that names none writes to My Drive.
    into: string[]
    needsInto?: boolean
}

type ToolRule = { kind: 'search' } | { kind: 'refused' } | { kind: 'targets'; targets: (args: Record<string, unknown>) => Targets }

const text = (value: unknown): string[] => (typeof value === 'string' && value.trim() ? [value.trim()] : [])
const commaList = (value: unknown): string[] => (typeof value === 'string' ? value.split(',').map(part => part.trim()).filter(Boolean) : [])
const list = (value: unknown): string[] => (Array.isArray(value) ? value.flatMap(text) : text(value))

const onFile = (key: string): ToolRule => ({ kind: 'targets', targets: args => ({ files: text(args[key]), needsFile: true, into: [] }) })
const intoFolder = (key: string): ToolRule => ({ kind: 'targets', targets: args => ({ files: [], into: text(args[key]), needsInto: true }) })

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
    GOOGLEDRIVE_MOVE_FILE: { kind: 'targets', targets: args => ({ files: text(args.file_id), needsFile: true, into: commaList(args.add_parents), needsInto: true }) },
    GOOGLEDRIVE_UPDATE_FILE_PUT: { kind: 'targets', targets: args => ({ files: text(args.fileId), needsFile: true, into: commaList(args.add_parents), needsInto: commaList(args.remove_parents).length > 0 }) },
    // Without `parents`, the copy lands beside the original.
    GOOGLEDRIVE_COPY_FILE_ADVANCED: { kind: 'targets', targets: args => ({ files: text(args.fileId), needsFile: true, into: list(args.parents) }) },
    GOOGLEDRIVE_LIST_SHARED_DRIVES: { kind: 'refused' },
}

const SHORTCUT = 'application/vnd.google-apps.shortcut'
const MAX_DEPTH = 40
const SEARCH_PAGE_MAX = 100
const LOOKUPS_AT_ONCE = 8
// What a search must return of each file for the hub to place it without asking Google again.
const PLACING_FIELDS = ['parents', 'mimeType', 'shortcutDetails']

function folderNames(picks: DriveFolderPicks): string {
    const names = picks.map(pick => `"${pick.path.at(-1)?.name ?? pick.folderId}" (id ${pick.folderId})`)
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

// Told with every tool, so the coworker knows before it tries.
export function driveScopeNote(picks: DriveFolderPicks): string {
    return `This Google Drive account is limited to the folders ${folderNames(picks)} and everything under them: anything else is refused.`
}

function outsideMessage(picks: DriveFolderPicks, what: string): string {
    return `${what} is outside the folders this Google Drive account is limited to: ${folderNames(picks)} and what is under them. Do not look for another way in; tell the user, who can widen the account's access in the Vault.`
}

function needsFileMessage(tool: string): string {
    return `${tool} needs the id of the file it acts on.`
}

function needsFolderMessage(picks: DriveFolderPicks): string {
    return `This Google Drive account is limited to ${folderNames(picks)} and what is under them. Give the id of one of those folders, or of a folder under them, as the destination.`
}

type FileFacts = { parents: string[]; shortcutTarget?: string }

function factsOf(data: unknown): FileFacts | null {
    const record = isRecord(data) && typeof data.id === 'string' ? data : isRecord(data) ? Object.values(data).find(value => isRecord(value) && typeof value.id === 'string') : undefined
    if (!isRecord(record)) return null
    const details = isRecord(record.shortcutDetails) ? record.shortcutDetails : null
    const shortcutTarget = record.mimeType === SHORTCUT && typeof details?.targetId === 'string' ? details.targetId : undefined
    return { parents: Array.isArray(record.parents) ? record.parents.filter((id): id is string => typeof id === 'string') : [], shortcutTarget }
}

const FOLDER_PARENTS_TTL_MS = 30_000
const FOLDER_PARENTS_SWEEP_AT = 5_000
const folderParents = new Map<string, { facts: FileFacts; at: number }>()

function cachedParents(key: string): FileFacts | null {
    const cached = folderParents.get(key)
    if (!cached) return null
    if (Date.now() - cached.at < FOLDER_PARENTS_TTL_MS) return cached.facts
    folderParents.delete(key)
    return null
}

// Set once, when Google has just answered: reading it again never extends its life.
function cacheParents(key: string, facts: FileFacts): void {
    if (folderParents.size >= FOLDER_PARENTS_SWEEP_AT) {
        const now = Date.now()
        for (const [stale, entry] of folderParents) if (now - entry.at >= FOLDER_PARENTS_TTL_MS) folderParents.delete(stale)
    }
    folderParents.set(key, { facts, at: Date.now() })
}

// Composio may fail with an empty `error` and the provider's status in `data`.
function isNotFound(out: ComposioExecuteResult): boolean {
    return /not ?found|404/i.test(out.error ?? '') || (isRecord(out.data) && out.data.status_code === 404)
}

// Whether a file or folder is a chosen folder or sits somewhere under one. Unknown to Google, or
// unreadable, counts as outside.
class ScopeCheck {
    private readonly chosen: Set<string>
    private readonly known = new Map<string, Promise<FileFacts | null>>()

    constructor(private readonly call: DriveScopeCall) {
        this.chosen = new Set(call.picks.map(pick => pick.folderId))
    }

    remember(id: string, facts: FileFacts): void {
        if (!this.known.has(id)) this.known.set(id, Promise.resolve(facts))
    }

    // A folder's parents (`cacheable`) are kept a few seconds across calls; a file's never are.
    private facts(id: string, cacheable: boolean): Promise<FileFacts | null> {
        const cacheKey = `${this.call.userId}:${id}`
        const cached = cachedParents(cacheKey)
        if (cached) return Promise.resolve(cached)
        let pending = this.known.get(id)
        if (!pending) {
            pending = this.call.execute('GOOGLEDRIVE_GET_FILE_METADATA', { fileId: id, fields: 'id,parents,mimeType,shortcutDetails', supportsAllDrives: true }).then(out => {
                if (out.successful) {
                    const facts = factsOf(out.data)
                    if (facts && cacheable) cacheParents(cacheKey, facts)
                    return facts
                }
                if (isNotFound(out)) return null
                // Thrown to the proxy, which tells a lost connection from an outage as for any call.
                throw new Error(out.error || 'Google Drive could not tell where that file is')
            })
            this.known.set(id, pending)
        }
        return pending
    }

    async inScope(id: string, depth = 0): Promise<boolean> {
        if (this.chosen.has(id)) return true
        if (depth > MAX_DEPTH) return false
        const facts = await this.facts(id, depth > 0)
        if (!facts) return false
        if (facts.shortcutTarget && depth === 0 && !(await this.inScope(facts.shortcutTarget, 0))) return false
        for (const parent of facts.parents) if (await this.inScope(parent, depth + 1)) return true
        return false
    }
}

// The refusal the coworker gets instead of the call, or null when the call stays in the scope.
export async function driveScopeRefusal(call: DriveScopeCall, tool: string, args: Record<string, unknown>): Promise<string | null> {
    const rule = DRIVE_TOOL_RULES[tool]
    if (!rule || rule.kind === 'refused') return `${tool} is not available on a Google Drive account limited to some folders. ${driveScopeNote(call.picks)}`
    if (rule.kind === 'search') return null
    const { files, needsFile, into, needsInto } = rule.targets(args)
    if (needsFile && files.length === 0) return needsFileMessage(tool)
    if (needsInto && into.length === 0) return needsFolderMessage(call.picks)
    const check = new ScopeCheck(call)
    for (const id of files) if (!(await check.inScope(id))) return outsideMessage(call.picks, `The file ${id}`)
    for (const id of into) if (!(await check.inScope(id))) return outsideMessage(call.picks, `The folder ${id}`)
    return null
}

// Each file a search returns asks for what places it, so it is not looked up again.
function withPlacingFields(fields: unknown): unknown {
    if (typeof fields !== 'string') return fields
    return fields.replace(/files\(([^)]*)\)/, (_, inner: string) => {
        const asked = inner.split(',').map(field => field.trim())
        return `files(${[inner, ...PLACING_FIELDS.filter(field => !asked.includes(field))].filter(Boolean).join(',')})`
    })
}

// A search returns one bounded page, so the files it finds can each be placed.
export function driveScopeArgs(tool: string, args: Record<string, unknown>): Record<string, unknown> {
    if (tool === 'GOOGLEDRIVE_FIND_FILE') {
        const bounded = { ...args, pageSize: Math.min(Number(args.pageSize) || SEARCH_PAGE_MAX, SEARCH_PAGE_MAX) }
        return 'fields' in args ? { ...bounded, fields: withPlacingFields(args.fields) } : bounded
    }
    if (tool === 'GOOGLEDRIVE_FIND_FOLDER') return { ...args, page_size: Math.min(Number(args.page_size) || SEARCH_PAGE_MAX, SEARCH_PAGE_MAX) }
    return args
}

async function keepEach<T>(items: T[], keep: (item: T) => Promise<boolean>): Promise<T[]> {
    const verdicts: boolean[] = new Array(items.length)
    for (let start = 0; start < items.length; start += LOOKUPS_AT_ONCE) {
        const batch = items.slice(start, start + LOOKUPS_AT_ONCE)
        const answers = await Promise.all(batch.map(keep))
        answers.forEach((answer, offset) => (verdicts[start + offset] = answer))
    }
    return items.filter((_, index) => verdicts[index])
}

const isFile = (item: unknown): item is Record<string, unknown> & { id: string } => isRecord(item) && typeof item.id === 'string'
const isPlain = (item: unknown) => item === null || ['string', 'number', 'boolean'].includes(typeof item)

// Every list of files, wherever it sits in the answer, loses what lies outside the scope. A list the hub
// cannot place (objects without an id) is dropped rather than passed on unchecked.
async function scoped(check: ScopeCheck, value: unknown): Promise<unknown> {
    if (Array.isArray(value)) {
        if (value.every(isPlain)) return value
        if (!value.every(isFile)) return []
        for (const item of value) if (Array.isArray(item.parents)) check.remember(item.id, factsOf(item) as FileFacts)
        return keepEach(value, item => check.inScope(item.id))
    }
    if (!isRecord(value)) return value
    if (isFile(value)) return (await check.inScope(value.id)) ? value : {}
    const entries = await Promise.all(Object.entries(value).map(async ([key, inner]) => [key, await scoped(check, inner)] as const))
    return Object.fromEntries(entries)
}

// What a search found, less what lies outside the scope.
export async function keepInDriveScope(call: DriveScopeCall, tool: string, data: unknown): Promise<unknown> {
    if (DRIVE_TOOL_RULES[tool]?.kind !== 'search') return data
    return scoped(new ScopeCheck(call), data)
}
