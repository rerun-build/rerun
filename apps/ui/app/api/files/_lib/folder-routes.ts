import { LEGACY_UPLOAD_MAX_BYTES, MAX_UPLOAD_FILE_BYTES, readCapped, reportBestEffortFailure } from '@rerun/contracts'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { resolveFilesBase } from '@/app/api/files/_lib/files-base'
import * as engine from '@/lib/engine/client'
import type { EngineConnection } from '@/lib/engine/types'
import { rawFileHeaders } from '@/lib/files/content-type'
import { invalidDir, invalidName } from '@/lib/files/path-guards'
import { getTranslations } from 'next-intl/server'

// What a file route does with the folder its query names (`agentId`, or `scope=shared`) once it is
// let through: streamed into the machine, or read back from it. The Chief of Staff's own routes,
// which older app builds still call, land in its folder on the same machine through here.

const MB = 1024 * 1024
const RANGE_HEADERS = ['Accept-Ranges', 'Content-Range', 'Content-Length'] as const
const EMPTY_FILE_RANGE = 'bytes */0'
const RAW_CACHE_CONTROL = 'private, max-age=60'

type UploadCopy = Awaited<ReturnType<typeof getTranslations<'files.uploadOutcome'>>>

const unauthenticated = () => Response.json({ error: 'Unauthorized', code: 'notAuthenticated' }, { status: 401 })

async function resolveUploadTarget(agentId: string | null, shared: boolean): Promise<{ conn: EngineConnection; base: string }> {
    if (agentId) {
        const target = await resolveRunTarget(agentId)
        return { conn: target.conn, base: engine.agentFilesBase(target.engineAgentId) }
    }
    if (shared) {
        await requirePermission('brain.edit')
        return { conn: await requireWorkspaceConnection(), base: '/shared/files' }
    }
    throw new AuthorizationError('missingFileTarget')
}

export async function uploadToFolder(req: Request, url: URL): Promise<Response> {
    const agentId = url.searchParams.get('agentId')
    const shared = url.searchParams.get('scope') === 'shared'
    const dir = url.searchParams.get('dir') ?? ''
    const name = url.searchParams.get('name') ?? ''
    const size = Number(url.searchParams.get('size') ?? 0)

    if (invalidName(name)) return Response.json({ error: 'Invalid file name' }, { status: 400 })
    if (invalidDir(dir)) return Response.json({ error: 'Invalid directory' }, { status: 400 })
    const t = await getTranslations('files.uploadOutcome')
    if (size > MAX_UPLOAD_FILE_BYTES) {
        return Response.json({ error: t('oversized', { names: name, more: 0, count: 1, limit: MAX_UPLOAD_FILE_BYTES / MB }) }, { status: 413 })
    }
    if (!req.body) return Response.json({ error: 'Expected the file bytes as the request body' }, { status: 400 })

    let workspaceId: number | undefined
    try {
        const { conn, base } = await resolveUploadTarget(agentId, shared)
        workspaceId = conn.workspaceId

        if (!(await engine.supportsStreamedUploads(conn))) {
            return await uploadThroughLegacyRoute(conn, base, { dir, name, size, req }, t)
        }

        try {
            const result = await engine.uploadFileStream(conn, base, { dir, name, body: req.body, size: size || null, signal: req.signal })
            return Response.json(result, { status: 201 })
        } catch (err) {
            // The capability cache can outlive a Box that rolled back. Falling back once beats
            // failing an upload the old route could still have carried.
            if (err instanceof engine.EngineUploadError && (err.status === 404 || err.status === 405)) {
                engine.forgetEngineCapabilities(conn)
                return Response.json({ error: t('machineUpdating') }, { status: 409 })
            }
            throw err
        }
    } catch (err) {
        const response = uploadErrorResponse(err, name, t)
        if (response.status === 502) reportBestEffortFailure(err, 'file not uploaded', { workspaceId, agentId, bytes: size })
        return response
    }
}

// A machine whose engine predates the streamed route can still take the multipart one, as long as the
// file is small enough for it to hold in memory twice.
async function uploadThroughLegacyRoute(conn: EngineConnection, base: string, input: { dir: string; name: string; size: number; req: Request }, t: UploadCopy): Promise<Response> {
    const tooLarge = () => Response.json({ error: t('engineUpdateNeeded', { limit: LEGACY_UPLOAD_MAX_BYTES / MB }) }, { status: 409 })
    if (input.size > LEGACY_UPLOAD_MAX_BYTES) return tooLarge()
    // The size is the caller's word: the bytes are counted as they come.
    const bytes = input.req.body ? await readCapped(input.req.body, LEGACY_UPLOAD_MAX_BYTES) : new Uint8Array()
    if (!bytes) return tooLarge()
    await engine.uploadFile(conn, base, new File([bytes], input.name), input.dir)
    return Response.json({ path: [input.dir, input.name].filter(Boolean).join('/'), bytes: bytes.byteLength }, { status: 201 })
}

function uploadErrorResponse(err: unknown, name: string, t: UploadCopy): Response {
    if (err instanceof UnauthenticatedError) return unauthenticated()
    if (err instanceof AuthorizationError) return Response.json({ error: err.message }, { status: 403 })
    if (err instanceof engine.EngineUploadError) {
        const status = err.status === 400 || err.status === 507 ? err.status : 502
        return Response.json({ error: err.message }, { status })
    }
    if (err instanceof Error && err.name === 'AbortError') return new Response(null, { status: 499 })
    return Response.json({ error: t('machineUnreachable', { name }) }, { status: 502 })
}

function pickHeaders(res: Response, names: readonly string[]): Record<string, string> {
    return Object.fromEntries(
        names.flatMap(name => {
            const value = res.headers.get(name)
            return value === null ? [] : [[name, value]]
        }),
    )
}

export async function readFromFolder(req: Request, url: URL): Promise<Response> {
    try {
        const target = await resolveFilesBase(url)
        if (target instanceof Response) return target
        const { conn, base, path } = target

        const res = await engine.fetchRawFile(conn, base, path, req.headers.get('range'))
        if (res.status === 416) {
            // No range of an empty file can be satisfied, yet reading its start is no mistake: it gets the whole, empty file.
            if (res.headers.get('Content-Range') === EMPTY_FILE_RANGE) {
                return new Response(null, { status: 200, headers: { ...rawFileHeaders(path), 'Content-Length': '0', 'Cache-Control': RAW_CACHE_CONTROL } })
            }
            return new Response(null, { status: 416, headers: pickHeaders(res, RANGE_HEADERS) })
        }
        if (!res.ok || !res.body) {
            return Response.json({ error: 'File not found' }, { status: res.status === 404 ? 404 : 502 })
        }

        // An engine older than byte ranges answers 200 with the whole file, which is still a valid answer.
        return new Response(res.body, {
            status: res.status === 206 ? 206 : 200,
            headers: {
                ...pickHeaders(res, RANGE_HEADERS),
                // Our own mapping wins over the engine's: it labels a voice recording octet-stream,
                // which no browser will play back, and a `.html` text/html, which must not render here.
                ...rawFileHeaders(path),
                'Cache-Control': RAW_CACHE_CONTROL,
            },
        })
    } catch (err) {
        if (err instanceof UnauthenticatedError) return unauthenticated()
        if (err instanceof AuthorizationError) return Response.json({ error: 'File not found' }, { status: 404 })
        console.error('[files/raw] failed', url.search, err)
        return Response.json({ error: err instanceof Error ? err.message : 'Failed to read file' }, { status: 500 })
    }
}
