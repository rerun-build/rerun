import { isRecord, type DriveFolderPicks } from '@rerun/contracts'

import type { ComposioExecuteResult } from './client'

// A drive account of the Vault held to some folders (RER-1616 for Google Drive, RER-1800 for OneDrive):
// the hub refuses, before the provider is called, any tool whose file or destination is not in a chosen
// folder or under one, and keeps out of a search whatever lies elsewhere. A tool the provider's table does
// not know is refused: a tool Composio adds later reaches nothing until it is read and listed there.

export type Execute = (tool: string, args: Record<string, unknown>) => Promise<ComposioExecuteResult>

// A file or folder, and the drive it sits in when the call names one.
export type Place = { id: string; drive?: string }

export type FileFacts = {
    parents: Place[]
    // What a shortcut stands for: reaching it reaches that file too.
    alias?: Place
}

type Targets = {
    // Files or folders the call reads or changes; each must be in the scope.
    files: Place[]
    // A call on a file that names none is refused: a parameter Composio renamed would pass unchecked.
    needsFile?: boolean
    // Folders the call writes into; each must be in the scope, and a call that names none writes to the top of the drive.
    into: Place[]
    needsInto?: boolean
}

// `search`: what comes back is kept to the scope. `placed`: the destination folder, given by id or by path
// in `key`, is found, checked, then handed to the tool in the provider's own unambiguous form; the names
// in `nameKeys` are joined to that path, so none may climb out of it.
export type ToolRule =
    | { kind: 'search' }
    | { kind: 'refused' }
    | { kind: 'targets'; targets: (args: Record<string, unknown>) => Targets }
    | { kind: 'placed'; key: string; nameKeys: string[]; drive: (args: Record<string, unknown>) => string | undefined }

type ResolvedFolder = { place: Place; argument: string }

export type DriveScopeProvider = {
    name: string
    rules: Record<string, ToolRule>
    // Where a file sits; null when the provider does not know it. Throws when it cannot tell.
    lookup: (execute: Execute, place: Place) => Promise<FileFacts | null>
    // What an item a search returned already says of where it sits, so it is not looked up again.
    placing: (item: Record<string, unknown>) => FileFacts | null
    scopeArgs: (tool: string, args: Record<string, unknown>) => Record<string, unknown>
    // A call aimed at another drive than the account's own (a site, a group, another person).
    elsewhere?: (args: Record<string, unknown>) => boolean
    resolveFolder?: (execute: Execute, value: string, drive: string | undefined) => Promise<ResolvedFolder | null>
}

export type DriveScopeCall = { provider: DriveScopeProvider; picks: DriveFolderPicks; execute: Execute; userId: string }

export const trimmedText = (value: unknown): string[] => (typeof value === 'string' && value.trim() ? [value.trim()] : [])

export const placesOf = (ids: string[], drive?: string): Place[] => ids.map(id => (drive ? { id, drive } : { id }))

const MAX_DEPTH = 40
const LOOKUPS_AT_ONCE = 8

function folderNames(picks: DriveFolderPicks): string {
    const names = picks.map(pick => `"${pick.path.at(-1)?.name ?? pick.folderId}" (id ${pick.folderId})`)
    return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

// Told with every tool, so the coworker knows before it tries.
export function driveScopeNote(provider: DriveScopeProvider, picks: DriveFolderPicks): string {
    return `This ${provider.name} account is limited to the folders ${folderNames(picks)} and everything under them: anything else is refused.`
}

function outsideMessage(call: DriveScopeCall, what: string): string {
    return `${what} is outside the folders this ${call.provider.name} account is limited to: ${folderNames(call.picks)} and what is under them. Do not look for another way in; tell the user, who can widen the account's access in the Vault.`
}

function needsFileMessage(tool: string): string {
    return `${tool} needs the id of the file it acts on.`
}

function needsFolderMessage(call: DriveScopeCall): string {
    return `This ${call.provider.name} account is limited to ${folderNames(call.picks)} and what is under them. Give the id of one of those folders, or of a folder under them, as the destination.`
}

const NAME_WITH_PATH = /[\\/]/

function elsewhereMessage(call: DriveScopeCall): string {
    return `This ${call.provider.name} account is limited to ${folderNames(call.picks)} and what is under them, in its own drive: a call on a site, a group or another person's drive is refused.`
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

// Set once, when the provider has just answered: reading it again never extends its life.
function cacheParents(key: string, facts: FileFacts): void {
    if (folderParents.size >= FOLDER_PARENTS_SWEEP_AT) {
        const now = Date.now()
        for (const [stale, entry] of folderParents) if (now - entry.at >= FOLDER_PARENTS_TTL_MS) folderParents.delete(stale)
    }
    folderParents.set(key, { facts, at: Date.now() })
}

// Composio may fail with an empty `error` and the provider's status in `data`.
export function isNotFound(out: ComposioExecuteResult): boolean {
    return /not ?found|404/i.test(out.error ?? '') || (isRecord(out.data) && out.data.status_code === 404)
}

const placeKey = (place: Place) => `${place.drive ?? ''}:${place.id}`

// Whether a file or folder is a chosen folder or sits somewhere under one. Unknown to the provider, or
// unreadable, counts as outside.
class ScopeCheck {
    private readonly chosen: Set<string>
    private readonly known = new Map<string, Promise<FileFacts | null>>()

    constructor(private readonly call: DriveScopeCall) {
        this.chosen = new Set(call.picks.map(pick => pick.folderId))
    }

    remember(place: Place, facts: FileFacts): void {
        if (!this.known.has(placeKey(place))) this.known.set(placeKey(place), Promise.resolve(facts))
    }

    // A folder's parents (`cacheable`) are kept a few seconds across calls; a file's never are.
    private facts(place: Place, cacheable: boolean): Promise<FileFacts | null> {
        const cacheKey = `${this.call.userId}:${placeKey(place)}`
        const cached = cachedParents(cacheKey)
        if (cached) return Promise.resolve(cached)
        let pending = this.known.get(placeKey(place))
        if (!pending) {
            pending = this.call.provider.lookup(this.call.execute, place).then(facts => {
                if (facts && cacheable) cacheParents(cacheKey, facts)
                return facts
            })
            this.known.set(placeKey(place), pending)
        }
        return pending
    }

    async inScope(place: Place, depth = 0): Promise<boolean> {
        if (this.chosen.has(place.id)) return true
        if (depth > MAX_DEPTH) return false
        const facts = await this.facts(place, depth > 0)
        if (!facts) return false
        if (facts.alias && depth === 0 && !(await this.inScope(facts.alias, 0))) return false
        for (const parent of facts.parents) if (await this.inScope(parent, depth + 1)) return true
        return false
    }
}

// Either the refusal the coworker gets instead of the call, or the arguments the call goes on with.
export type DriveScopeVerdict = { refusal: string } | { args: Record<string, unknown> }

export async function driveScopeVerdict(call: DriveScopeCall, tool: string, args: Record<string, unknown>): Promise<DriveScopeVerdict> {
    const rule = call.provider.rules[tool]
    if (!rule || rule.kind === 'refused') return { refusal: `${tool} is not available on a ${call.provider.name} account limited to some folders. ${driveScopeNote(call.provider, call.picks)}` }
    if (call.provider.elsewhere?.(args)) return { refusal: elsewhereMessage(call) }
    if (rule.kind === 'search') return { args }
    const check = new ScopeCheck(call)
    if (rule.kind === 'placed') {
        if (rule.nameKeys.some(key => trimmedText(args[key]).some(name => NAME_WITH_PATH.test(name)))) return { refusal: 'A file or folder name cannot hold / or \\.' }
        const value = trimmedText(args[rule.key])[0]
        const folder = value && value !== '/' && call.provider.resolveFolder ? await call.provider.resolveFolder(call.execute, value, rule.drive(args)) : null
        if (!folder) return { refusal: needsFolderMessage(call) }
        if (!(await check.inScope(folder.place))) return { refusal: outsideMessage(call, `The folder ${value}`) }
        return { args: { ...args, [rule.key]: folder.argument } }
    }
    const { files, needsFile, into, needsInto } = rule.targets(args)
    if (needsFile && files.length === 0) return { refusal: needsFileMessage(tool) }
    if (needsInto && into.length === 0) return { refusal: needsFolderMessage(call) }
    for (const place of files) if (!(await check.inScope(place))) return { refusal: outsideMessage(call, `The file ${place.id}`) }
    for (const place of into) if (!(await check.inScope(place))) return { refusal: outsideMessage(call, `The folder ${place.id}`) }
    return { args }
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

// The file an answer describes: the answer itself, or the first object in it that has an id.
export function fileRecordOf(data: unknown): Record<string, unknown> | null {
    if (isFile(data)) return data
    return (isRecord(data) ? Object.values(data).find(isFile) : undefined) ?? null
}
const isPlain = (item: unknown) => item === null || ['string', 'number', 'boolean'].includes(typeof item)

// Every list of files, wherever it sits in the answer, loses what lies outside the scope. A list the hub
// cannot place (objects without an id) is dropped rather than passed on unchecked.
async function scoped(provider: DriveScopeProvider, check: ScopeCheck, value: unknown): Promise<unknown> {
    if (Array.isArray(value)) {
        if (value.every(isPlain)) return value
        if (!value.every(isFile)) return []
        for (const item of value) {
            const facts = provider.placing(item)
            if (facts) check.remember({ id: item.id }, facts)
        }
        return keepEach(value, item => check.inScope({ id: item.id }))
    }
    if (!isRecord(value)) return value
    if (isFile(value)) return (await check.inScope({ id: value.id })) ? value : {}
    const entries = await Promise.all(Object.entries(value).map(async ([key, inner]) => [key, await scoped(provider, check, inner)] as const))
    return Object.fromEntries(entries)
}

// What a search found, less what lies outside the scope.
export async function keepInDriveScope(call: DriveScopeCall, tool: string, data: unknown): Promise<unknown> {
    if (call.provider.rules[tool]?.kind !== 'search') return data
    return scoped(call.provider, new ScopeCheck(call), data)
}
