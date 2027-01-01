import { MAX_PUBLISHED_FILE_BYTES, MAX_PUBLISHED_FILES, readCapped } from '@rerun/contracts'
import { fetchRawFile, listFiles } from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { siteContentType, withUtf8Charset } from '@/lib/files/content-type'
import { discardBody } from '@/lib/net/discard-body'
import { siteObjectKey } from '@/lib/published/site-path'
import { htmlTitle } from '@/lib/published/title'
import { viewerKindOf } from '@/lib/published/viewer-kind'
import type { createServiceRoleClient } from '@/supabase/serviceRole'

// What a publish reads from the engine (a file, or every file of a folder) and the limits it keeps, with
// the upload to the private bucket for a machine whose engine cannot keep its published files yet
// (publish-machine.ts otherwise).

export const PUBLISHED_BUCKET = 'published'
// A page is read whole (its title, the badge written into it), and so is each file of a site. So are a
// Markdown or CSV file (its viewer) and an image (its thumbnail), on every open for the first two.
export const MAX_PUBLISH_BYTES = 25 * 1024 * 1024
const READ_WHOLE_KINDS = new Set(['markdown', 'csv', 'image'])
const toMB = (bytes: number) => bytes / 1024 / 1024
const MAX_SITE_DEPTH = 8
const MAX_SITE_BYTES = 50 * 1024 * 1024
const SITE_UPLOAD_CONCURRENCY = 8
export const SITE_ENTRY = 'index.html'
// Past the limits, the person who wanted the file still gets it: the Files tab streams it whole.
const DOWNLOAD_INSTEAD = 'To get it anyway, download it from the Files tab: right-click > Download, or Download as ZIP for a folder. Downloads have none of these limits.'
// Just under the 180 s the coworker's tool waits: past it, nobody is left to read the answer.
const ENGINE_READ_TIMEOUT_MS = 175_000
const HEAD_BYTES = 64 * 1024

export type ServiceClient = ReturnType<typeof createServiceRoleClient>
type PublishedKind = 'file' | 'site'

export function publishedFileName(path: string): string {
    return path.split(/[\\/]/).pop() || 'file'
}

export function joinPath(dir: string, name: string): string {
    return dir === '.' || dir === '' ? name : `${dir}/${name}`
}

export async function isDirectory(conn: EngineConnection, base: string, path: string): Promise<boolean> {
    if (path === '.') return true
    const slash = path.lastIndexOf('/')
    const parent = slash === -1 ? '.' : path.slice(0, slash)
    const entries = await listFiles(conn, base, parent)
    return entries.some(entry => entry.name === path.slice(slash + 1) && entry.type === 'dir')
}

// Every file of a folder about to be published, as paths relative to it. Dotfiles, .git and
// node_modules are a project's plumbing, never part of what a visitor should be able to fetch.
export async function listSiteFiles(conn: EngineConnection, base: string, root: string): Promise<string[]> {
    const files: string[] = []
    let totalBytes = 0
    const walk = async (rel: string, depth: number): Promise<void> => {
        if (depth > MAX_SITE_DEPTH) throw new Error(`Folder is nested too deep to publish (max ${MAX_SITE_DEPTH} levels).`)
        for (const entry of await listFiles(conn, base, joinPath(root, rel))) {
            if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
            const entryRel = joinPath(rel, entry.name)
            if (entry.type === 'dir') {
                await walk(entryRel, depth + 1)
                continue
            }
            if (entry.size > MAX_PUBLISH_BYTES) throw new Error(`File too large to publish: ${entryRel} (max ${toMB(MAX_PUBLISH_BYTES)} MB per file). ${DOWNLOAD_INSTEAD}`)
            totalBytes += entry.size
            files.push(entryRel)
            if (files.length > MAX_PUBLISHED_FILES) throw new Error(`Folder has too many files to publish (max ${MAX_PUBLISHED_FILES}). ${DOWNLOAD_INSTEAD}`)
            if (totalBytes > MAX_SITE_BYTES) throw new Error(`Folder too large to publish (max ${toMB(MAX_SITE_BYTES)} MB in total). ${DOWNLOAD_INSTEAD}`)
        }
    }
    await walk('', 0)
    if (!files.includes(SITE_ENTRY)) throw new Error(`A published folder needs an ${SITE_ENTRY} at its root: ${root}`)
    return files
}

async function readWorkspaceFile(conn: EngineConnection, base: string, path: string): Promise<Response> {
    const res = await fetchRawFile(conn, base, path, null, AbortSignal.timeout(ENGINE_READ_TIMEOUT_MS))
    if (res.status === 404) throw new Error(`File not found in workspace: ${path}`)
    if (!res.ok) throw new Error(`Failed to read file from engine: ${res.status}`)
    return res
}

// Storage answers 413 past the global limit of its project, which an install may have left under ours.
async function uploadObject(supabase: ServiceClient, key: string, body: Uint8Array | ReadableStream<Uint8Array>, contentType: string, size: number): Promise<void> {
    const { error } = await supabase.storage.from(PUBLISHED_BUCKET).upload(key, body, { contentType, upsert: true })
    if (!error) return
    if (error.status === 413 || error.statusCode === '413') throw new Error(`File too large to publish (${toMB(size).toFixed(1)} MB): the storage of this install takes smaller files. ${DOWNLOAD_INSTEAD}`)
    throw new Error(`Storage upload failed: ${error.message}`)
}

export type StoredObjects = { kind: string; storage_key: string; files: string[] | null; thumbnail_key?: string | null }

export function storageKeysOf(row: StoredObjects): string[] {
    const keys = row.kind !== 'site' ? [row.storage_key] : (row.files ?? []).map((_, index) => siteObjectKey(row.storage_key, index))
    return row.thumbnail_key ? [...keys, row.thumbnail_key] : keys
}

// Best effort: no link points there any more.
export async function removeFromBucket(supabase: ServiceClient, keys: string[]): Promise<void> {
    const { error } = await supabase.storage.from(PUBLISHED_BUCKET).remove(keys).catch((error: unknown) => ({ error }))
    if (error) console.warn('[published] files left in the bucket', keys.length, error instanceof Error ? error.message : error)
}

export type UploadedObjects = { kind: PublishedKind; storedOn: 'machine' | 'bucket'; storageKey: string; files: string[] | null; contentType: string; size: number; title: string }

export function decodedTitle(bytes: Uint8Array, contentType: string, fallback: string): string {
    if (!contentType.startsWith('text/html')) return fallback
    return htmlTitle(new TextDecoder().decode(bytes.subarray(0, HEAD_BYTES))) ?? fallback
}

export function tooLarge(bytes: number | null, max: number): Error {
    const size = bytes === null ? '' : `${toMB(bytes).toFixed(1)} MB; `
    return new Error(`File too large to publish (${size}max ${toMB(max)} MB). ${DOWNLOAD_INSTEAD}`)
}

// Past MAX_PUBLISH_BYTES, only what nobody reads whole: a video a social network fetches by URL.
export function maxPublishBytes(contentType: string, path: string): number {
    return readWhole(contentType, path) ? MAX_PUBLISH_BYTES : MAX_PUBLISHED_FILE_BYTES
}

function readWhole(contentType: string, path: string): boolean {
    return contentType.startsWith('text/html') || READ_WHOLE_KINDS.has(viewerKindOf(contentType, path))
}

// What a file is and weighs, with its first bytes, where a page has its title.
export async function readFileHead(conn: EngineConnection, base: string, path: string): Promise<{ head: Uint8Array; contentType: string; size: number }> {
    const res = await fetchRawFile(conn, base, path, `bytes=0-${HEAD_BYTES - 1}`, AbortSignal.timeout(ENGINE_READ_TIMEOUT_MS))
    if (res.status === 416) throw new Error(`File is empty: ${path}`)
    if (res.status === 404) throw new Error(`File not found in workspace: ${path}`)
    if (!res.ok) throw new Error(`Failed to read file from engine: ${res.status}`)
    const contentType = withUtf8Charset(res.headers.get('Content-Type') ?? 'application/octet-stream')
    const size = Number(res.headers.get('Content-Range')?.split('/')[1] ?? res.headers.get('Content-Length'))
    return { head: new Uint8Array(await res.arrayBuffer()), contentType, size }
}

// The engine's listing gave each size, but the file may have grown since.
async function readPublishedBytes(res: Response, max: number): Promise<Uint8Array> {
    const bytes = res.body ? await readCapped(res.body, max) : new Uint8Array()
    if (!bytes) throw tooLarge(null, max)
    return bytes
}

export async function uploadPublishedFile(supabase: ServiceClient, conn: EngineConnection, base: string, path: string, storageKey: string): Promise<UploadedObjects> {
    const res = await readWorkspaceFile(conn, base, path)
    const contentType = withUtf8Charset(res.headers.get('Content-Type') ?? 'application/octet-stream')
    const announced = Number(res.headers.get('Content-Length'))
    const max = maxPublishBytes(contentType, path)
    if (announced > max) {
        discardBody(res)
        throw tooLarge(announced, max)
    }

    if (!readWhole(contentType, path) && announced > 0 && res.body) {
        await uploadObject(supabase, storageKey, res.body, contentType, announced)
        return { kind: 'file', storedOn: 'bucket', storageKey, files: null, contentType, size: announced, title: publishedFileName(path) }
    }

    const bytes = await readPublishedBytes(res, max)
    if (bytes.byteLength === 0) throw new Error(`File is empty: ${path}`)
    await uploadObject(supabase, storageKey, bytes, contentType, bytes.byteLength)
    const title = decodedTitle(bytes, contentType, publishedFileName(path))
    return { kind: 'file', storedOn: 'bucket', storageKey, files: null, contentType, size: bytes.byteLength, title }
}

// A folder goes under a fresh prefix on every publish, and each file under its index in the
// manifest rather than its own name: the row only switches to the new prefix once every upload
// landed, so a republish never serves half a site, and no file name can trip Storage's key rules.
export async function uploadSite(supabase: ServiceClient, conn: EngineConnection, base: string, root: string, prefix: string): Promise<UploadedObjects> {
    const files = await listSiteFiles(conn, base, root)
    const entryIndex = files.indexOf(SITE_ENTRY)
    let title = publishedFileName(root)
    let size = 0
    let next = 0
    const worker = async (): Promise<void> => {
        while (next < files.length) {
            const index = next++
            const res = await readWorkspaceFile(conn, base, joinPath(root, files[index]))
            const bytes = await readPublishedBytes(res, MAX_PUBLISH_BYTES)
            size += bytes.byteLength
            if (index === entryIndex) title = decodedTitle(bytes, siteContentType(SITE_ENTRY), title)
            await uploadObject(supabase, siteObjectKey(prefix, index), bytes, siteContentType(files[index]), bytes.byteLength)
        }
    }
    try {
        await Promise.all(Array.from({ length: Math.min(SITE_UPLOAD_CONCURRENCY, files.length) }, worker))
    } catch (err) {
        await removeFromBucket(supabase, files.map((_, index) => siteObjectKey(prefix, index)))
        throw err
    }
    return { kind: 'site', storedOn: 'bucket', storageKey: prefix, files, contentType: siteContentType(SITE_ENTRY), size, title }
}
