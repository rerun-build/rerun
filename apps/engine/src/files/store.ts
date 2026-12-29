import { readFile, writeFile, mkdir, readdir, rm, rename, chmod, stat as fsStat, lstat } from 'node:fs/promises'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { setImmediate as yieldToEventLoop } from 'node:timers/promises'
import { TEXT_FILE_PAGE_CHARS } from '@rerun/contracts'
import { badRequest } from '../lib/errors.js'
import { newId } from '../lib/ids.js'
import { capAt } from '../lib/stream.js'
import { resolveWithinReal } from '../tools/sandbox.js'

export type FileEntry = {
    name: string
    type: 'file' | 'dir'
    size: number
    modifiedAt: string
}

export type TextPage = {
    content: string
    offset: number
    nextOffset: number | null
    totalChars: number
    truncated: boolean
}

const IGNORED_DIRS = new Set(['node_modules', '.git'])

// What the engine keeps in a workspace: the pages and results it saved, written outside the workspace.
// A search reaches them only when it is pointed there, so its result is marked (security/tool-sources.ts).
export const ENGINE_FILES_DIR = '.rerun'
const SEARCH_SKIPPED_DIRS = new Set([ENGINE_FILES_DIR])

export async function listEntries(root: string, rel: string): Promise<FileEntry[]> {
    const target = await resolveWithinReal(root, rel)
    if (!existsSync(target)) return []
    const entries = await readdir(target, { withFileTypes: true })
    const out: FileEntry[] = []
    for (const entry of entries) {
        const info = await fsStat(join(target, entry.name))
        out.push({
            name: entry.name,
            type: entry.isDirectory() ? 'dir' : 'file',
            size: info.size,
            modifiedAt: info.mtime.toISOString(),
        })
    }
    return out.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
}

export async function readText(root: string, rel: string): Promise<string> {
    return readFile(await resolveWithinReal(root, rel), 'utf8')
}

export function paginateText(content: string, offset: number): TextPage {
    const page = content.slice(offset, offset + TEXT_FILE_PAGE_CHARS)
    const end = offset + page.length
    const nextOffset = end < content.length ? end : null
    return { content: page, offset, nextOffset, totalChars: content.length, truncated: nextOffset !== null }
}

export type ByteRange = { start: number; end: number }

export async function fileSize(root: string, rel: string): Promise<number> {
    const info = await fsStat(await resolveWithinReal(root, rel))
    if (!info.isFile()) throw badRequest(`"${rel}" is not a file`)
    return info.size
}

// Streamed rather than read whole: a video sent to the chat can weigh more than a 512 MB Box can hold.
export async function readByteStream(root: string, rel: string, range?: ByteRange): Promise<ReadableStream<Uint8Array>> {
    return Readable.toWeb(createReadStream(await resolveWithinReal(root, rel), range)) as ReadableStream<Uint8Array>
}

// Written through a temp file for the same reason as `writeStream`: a disk that fills up mid-write
// would otherwise leave a half-written file behind. A symlink is written through directly, since
// renaming over it would replace the link instead of its target.
export async function writeText(root: string, rel: string, content: string): Promise<void> {
    const target = await resolveWithinReal(root, rel)
    await mkdir(dirname(target), { recursive: true })

    const existing = await lstat(target).catch(() => null)
    if (existing?.isSymbolicLink()) {
        await writeFile(target, content, 'utf8')
        return
    }

    const temp = `${target}.part-${newId().slice(0, 8)}`
    try {
        await writeFile(temp, content, 'utf8')
        if (existing) await chmod(temp, existing.mode)
        await rename(temp, target)
    } catch (err) {
        await rm(temp, { force: true })
        throw err
    }
}

export async function writeBytes(root: string, rel: string, data: Uint8Array): Promise<void> {
    const target = await resolveWithinReal(root, rel)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, data)
}

// Written through a temp file rather than straight to `target`: an upload that is cut off midway,
// or refused by the cap, would otherwise leave a truncated file that an agent reads as a whole one.
export async function writeStream(root: string, rel: string, body: ReadableStream<Uint8Array>, maxBytes: number): Promise<number> {
    const target = await resolveWithinReal(root, rel)
    await mkdir(dirname(target), { recursive: true })
    const temp = `${target}.part-${newId().slice(0, 8)}`

    let bytes = 0
    const count = new Transform({
        transform(chunk: Buffer, _encoding, callback) {
            bytes += chunk.byteLength
            callback(null, chunk)
        },
    })

    try {
        await pipeline(
            Readable.fromWeb(body as Parameters<typeof Readable.fromWeb>[0]),
            capAt(maxBytes, max => `This file is larger than the ${max / 1024 / 1024} MB upload limit.`),
            count,
            createWriteStream(temp),
        )
        await rename(temp, target)
        return bytes
    } catch (err) {
        await rm(temp, { force: true })
        throw err
    }
}

// `.`, `a/..` and the absolute root all resolve to the root itself, which `resolveWithinReal` lets
// through. The link itself is what gets removed or moved, never what it points to.
async function resolveBelow(root: string, rel: string, action: string): Promise<string> {
    const target = await resolveWithinReal(root, rel, { followLast: false })
    if (relative(root, target) === '') throw badRequest(`The root folder cannot be ${action}`)
    return target
}

export async function remove(root: string, rel: string): Promise<void> {
    await rm(await resolveBelow(root, rel, 'deleted'), { recursive: true, force: true })
}

export async function move(root: string, from: string, to: string): Promise<void> {
    const source = await resolveBelow(root, from, 'moved')
    const target = await resolveWithinReal(root, to, { followLast: false })
    await mkdir(dirname(target), { recursive: true })
    await rename(source, target)
}

export async function ensureDir(root: string, rel: string): Promise<void> {
    await mkdir(await resolveWithinReal(root, rel), { recursive: true })
}

export async function stat(root: string, rel: string): Promise<FileEntry> {
    const target = await resolveWithinReal(root, rel)
    const info = await fsStat(target)
    return {
        name: rel.split('/').pop() ?? rel,
        type: info.isDirectory() ? 'dir' : 'file',
        size: info.size,
        modifiedAt: info.mtime.toISOString(),
    }
}

// `keep` leaves out the files it refuses, and they do not count toward `limit`.
type WalkOptions = { skipHidden?: boolean; skipDirs?: ReadonlySet<string>; keep?: (path: string) => Promise<boolean> }

export async function walkFiles(dir: string, out: string[], limit: number, options: WalkOptions = {}): Promise<void> {
    if (out.length >= limit) return
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
        if (out.length >= limit) return
        if (options.skipHidden && entry.name.startsWith('.')) continue
        const path = join(dir, entry.name)
        if (entry.isDirectory()) {
            if (IGNORED_DIRS.has(entry.name) || options.skipDirs?.has(entry.name)) continue
            await walkFiles(path, out, limit, options)
        } else if (entry.isFile() && (!options.keep || (await options.keep(path)))) {
            out.push(path)
        }
    }
}

const MAX_SEARCHED_FILE_BYTES = 1024 * 1024
const BINARY_PROBE_BYTES = 8000

export async function readSearchableText(file: string): Promise<string | null> {
    const info = await fsStat(file)
    if (info.size > MAX_SEARCHED_FILE_BYTES) return null
    const buffer = await readFile(file)
    if (buffer.subarray(0, BINARY_PROBE_BYTES).includes(0)) return null
    return buffer.toString('utf8')
}

// The pattern comes from a model and runs on the engine's only thread: an unanchored `.*X.*` costs
// O(L²) on a line it does not match, and a saved page can hold millions of characters on one line.
// Matched against whole lines, one search held an engine for 16 hours (RER-1674).
export const SEARCH_LINE_CHARS = 2_000
export const SEARCH_BUDGET_MS = 20_000
const SEARCH_SLICE_MS = 50

// `cutLines`: the lines longer than SEARCH_LINE_CHARS, matched on their start only.
type TextSearch = { hits: string[]; outOfTime: boolean; cutLines: number }

export async function searchText(root: string, rel: string, pattern: string, maxResults: number, budgetMs = SEARCH_BUDGET_MS): Promise<TextSearch> {
    const regex = new RegExp(pattern)
    const start = await resolveWithinReal(root, rel)
    if (!existsSync(start)) return { hits: [], outOfTime: false, cutLines: 0 }
    const files: string[] = []
    await walkFiles(start, files, 20_000, { skipDirs: SEARCH_SKIPPED_DIRS })
    const deadline = Date.now() + budgetMs
    let sliceStartedAt = Date.now()
    let cutLines = 0
    const hits: string[] = []
    for (const file of files) {
        if (hits.length >= maxResults) break
        if (Date.now() >= deadline) return { hits, outOfTime: true, cutLines }
        const text = await readSearchableText(file).catch(() => null)
        if (text === null) continue
        sliceStartedAt = Date.now()
        const lines = text.split('\n')
        for (let i = 0; i < lines.length && hits.length < maxResults; i++) {
            const now = Date.now()
            if (now >= deadline) return { hits, outOfTime: true, cutLines }
            if (now - sliceStartedAt >= SEARCH_SLICE_MS) {
                await yieldToEventLoop()
                sliceStartedAt = Date.now()
            }
            const line = lines[i]
            const cut = line.length > SEARCH_LINE_CHARS
            if (cut) cutLines++
            if (regex.test(cut ? line.slice(0, SEARCH_LINE_CHARS) : line)) hits.push(`${relative(root, file)}:${i + 1}: ${line.trim().slice(0, 300)}`)
        }
    }
    return { hits, outOfTime: false, cutLines }
}
