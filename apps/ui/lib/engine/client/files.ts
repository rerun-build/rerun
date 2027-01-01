import { publishedCopyResultSchema, workspaceSearchResultSchema, type PublishedCopy, type WorkspaceSearchResult } from '@rerun/contracts'

import { engineFileContentSchema, engineFileEntriesListSchema, engineUploadResultSchema, type EngineConnection, type EngineFileContent, type EngineFileEntry } from '../types'
import { EngineUploadError } from './errors'
import { authHeaders, buildHeaders, fetchEngine, refusedRequest, request } from './http'

// The files of an agent live at /agents/:id/files, the folder shared by the workspace at /shared/files.
export const agentFilesBase = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/files`
export const SHARED_FILES_BASE = '/shared/files'
// What the agent published, as its links serve it: `<slug>/<version>/<index>` (`published.files`).
export const agentPublishedBase = (agentId: string) => `/agents/${encodeURIComponent(agentId)}/published`

// Past the fail-fast budget: the search reads every file of the machine, and the engine stops it at 1.5 s.
const SEARCH_TIMEOUT_MS = 8_000

export async function searchWorkspace(conn: EngineConnection, q: string, agentIds: string[], signal?: AbortSignal): Promise<WorkspaceSearchResult> {
    const timeout = AbortSignal.timeout(SEARCH_TIMEOUT_MS)
    const qs = new URLSearchParams({ q, agents: agentIds.join(',') })
    return request(conn, `/search?${qs.toString()}`, { method: 'GET', signal: signal ? AbortSignal.any([signal, timeout]) : timeout }, d => workspaceSearchResultSchema.parse(d))
}

export async function listFiles(conn: EngineConnection, base: string, path: string): Promise<EngineFileEntry[]> {
    return request(conn, `${base}?path=${encodeURIComponent(path)}`, { method: 'GET' }, d => engineFileEntriesListSchema.parse(d).entries)
}

export async function readFileText(conn: EngineConnection, base: string, path: string, offset = 0): Promise<EngineFileContent> {
    const page = offset > 0 ? `&offset=${offset}` : ''
    return request(conn, `${base}/read?path=${encodeURIComponent(path)}${page}`, { method: 'GET' }, d => engineFileContentSchema.parse(d))
}

export async function writeFileText(conn: EngineConnection, base: string, path: string, content: string): Promise<void> {
    await request(conn, base, { method: 'PUT', body: JSON.stringify({ path, content }) }, () => null)
}

export async function moveFile(conn: EngineConnection, base: string, from: string, to: string): Promise<void> {
    await request(conn, `${base}/move`, { method: 'POST', body: JSON.stringify({ from, to }) }, () => null)
}

export async function makeDir(conn: EngineConnection, base: string, path: string): Promise<void> {
    await request(conn, `${base}/dir`, { method: 'POST', body: JSON.stringify({ path }) }, () => null)
}

export async function deleteFile(conn: EngineConnection, base: string, path: string): Promise<void> {
    const res = await fetchEngine(`${conn.baseUrl}${base}?path=${encodeURIComponent(path)}`, { method: 'DELETE', headers: buildHeaders(conn) })
    if (!res.ok && res.status !== 404) throw await refusedRequest(res, 'DELETE', base)
}

export async function uploadFile(conn: EngineConnection, base: string, file: File, dir: string): Promise<void> {
    const form = new FormData()
    // `dir` already fully specifies the target directory, so send the file under
    // its basename only. Browsers put the full relative path into the multipart
    // filename for folder uploads, which would otherwise be duplicated onto dir.
    const name = file.name.split(/[\\/]/).pop() || file.name
    form.set('file', file, name)
    const qs = dir ? `?dir=${encodeURIComponent(dir)}` : ''
    const res = await fetchEngine(`${conn.baseUrl}${base}/raw${qs}`, { method: 'POST', headers: authHeaders(conn), body: form })
    if (!res.ok) throw await refusedRequest(res, 'POST', `${base}/raw`)
}

// The bytes stay on the machine: a new version of a link, copied from the agent's files. Answers the
// size of each copy, in the order asked.
export async function copyPublishedVersion(conn: EngineConnection, agentId: string, copy: PublishedCopy, signal: AbortSignal): Promise<number[]> {
    return request(conn, `${agentPublishedBase(agentId)}/copy`, { method: 'POST', body: JSON.stringify(copy), signal }, d => publishedCopyResultSchema.parse(d).sizes)
}

export type StreamUploadInput = {
    dir: string
    name: string
    body: ReadableStream<Uint8Array>
    size: number | null
    signal?: AbortSignal
}

// The bytes are relayed as the request body, never buffered here: `duplex: 'half'` is what lets
// undici pull from the browser's stream at the engine's pace instead of reading it all first.
// The size travels as a query parameter because `Content-Length` is a forbidden header for fetch.
export async function uploadFileStream(conn: EngineConnection, base: string, input: StreamUploadInput): Promise<{ path: string; bytes: number }> {
    const query = new URLSearchParams({ name: input.name })
    if (input.dir) query.set('dir', input.dir)
    if (input.size != null) query.set('size', String(input.size))

    const res = await fetchEngine(`${conn.baseUrl}${base}/raw?${query}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/octet-stream', ...authHeaders(conn) },
        body: input.body,
        signal: input.signal,
        duplex: 'half',
    } as RequestInit & { duplex: 'half' })

    if (!res.ok) {
        const body = await res.text().catch(() => 'Unknown error')
        throw new EngineUploadError(res.status, body)
    }
    return engineUploadResultSchema.parse(await res.json())
}

// Returns the raw fetch Response so a proxy route can stream the bytes straight
// through to the browser with the engine's Content-Type intact.
export async function fetchRawFile(conn: EngineConnection, base: string, path: string, range?: string | null, signal?: AbortSignal): Promise<Response> {
    const headers = authHeaders(conn)
    if (range) headers['Range'] = range
    return fetchEngine(`${conn.baseUrl}${base}/raw?path=${encodeURIComponent(path)}`, { method: 'GET', headers, signal })
}

// A folder as one ZIP, streamed like a raw file: the archive is built while it is sent. The browser's
// signal goes along, so a cancelled download stops the engine reading the disk.
export async function fetchFolderZip(conn: EngineConnection, base: string, path: string, signal?: AbortSignal): Promise<Response> {
    return fetchEngine(`${conn.baseUrl}${base}/zip?path=${encodeURIComponent(path)}`, { method: 'GET', headers: authHeaders(conn), signal })
}

// The bytes of a picture the engine keeps for a while (a capture of a linked computer's window), null
// once it dropped it.
export async function fetchEngineBytes(conn: EngineConnection, path: string): Promise<ArrayBuffer | null> {
    const res = await fetchEngine(`${conn.baseUrl}${path}`, { method: 'GET', headers: buildHeaders(conn), signal: AbortSignal.timeout(8_000) })
    if (res.status === 404) return null
    if (!res.ok) throw await refusedRequest(res, 'GET', path, { quoteBody: false })
    return res.arrayBuffer()
}
