import 'server-only'
import { getTranslations } from 'next-intl/server'
import { isInlineSafeContentType, withUtf8Charset } from '@/lib/files/content-type'
import type { PublishedEntry } from '@/lib/published/gate'
import { readForVisitor, type Unserved } from '@/lib/published/source'
import { publishedFileName } from '@/lib/services/publish-storage'

// How a published file goes out once its visitor was let through, on its own host or through `/p/<slug>`.

export const PUBLISHED_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Robots-Tag': 'noindex',
}

// Between two tries of a page whose machine is away: each try already waits for it (source.ts).
export const WAITING_REFRESH_SECONDS = 3
const RELAYED_HEADERS = ['Content-Length', 'Content-Range'] as const

export async function publishedNotFound(): Promise<Response> {
    const t = await getTranslations('publicPages.publishedSite')
    return new Response(t('notFound'), { status: 404, headers: { ...PUBLISHED_HEADERS, 'Cache-Control': 'no-store' } })
}

// For what is not a page: an image, a script, a file another service fetches. It says when to ask again.
export async function unservedFile(state: Unserved): Promise<Response> {
    if (state === 'unavailable') return publishedNotFound()
    const t = await getTranslations('publicPages.publishedSite')
    return new Response(t('waiting'), { status: 503, headers: { ...PUBLISHED_HEADERS, 'Cache-Control': 'no-store', 'Retry-After': String(WAITING_REFRESH_SECONDS) } })
}

function isStreamedMedia(contentType: string): boolean {
    return contentType.startsWith('video/') || contentType.startsWith('audio/')
}

// Passed on as it comes: a file loaded whole for each request is memory the app's server shares with
// everything else it runs, 200 MB at a time for the largest ones. A player asks for byte ranges as it
// plays, seeks and resumes, sometimes minutes apart: each one passes the access check again.
export async function streamPublished(entry: PublishedEntry, request: Request, key: string, contentType: string, extra: Record<string, string> = {}): Promise<Response> {
    const media = isStreamedMedia(contentType)
    const read = await readForVisitor(entry, key, media ? request.headers.get('range') : null)
    if (read.state !== 'ok') return unservedFile(read.state)
    const { response } = read

    const headers = new Headers({
        ...PUBLISHED_HEADERS,
        'Content-Type': contentType,
        'Cache-Control': entry.access === 'public' ? 'public, max-age=300' : 'private, max-age=300',
        ...(media ? { 'Accept-Ranges': 'bytes' } : {}),
        ...extra,
    })
    for (const name of RELAYED_HEADERS) {
        const value = response.headers.get(name)
        if (value) headers.set(name, value)
    }
    return new Response(response.status === 416 ? null : response.body, { status: response.status, headers })
}

function contentDisposition(name: string): string {
    const ascii = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
    return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`
}

// A single file as it is. A file a browser would run scripts in (HTML, SVG) only ever comes down as an
// attachment, never as a document of the host that serves it.
export async function streamPublishedFile(entry: PublishedEntry, request: Request, { download = false }: { download?: boolean } = {}): Promise<Response> {
    const contentType = withUtf8Charset(entry.content_type)
    if (!download && isInlineSafeContentType(contentType)) return streamPublished(entry, request, entry.storage_key, contentType)
    return streamPublished(entry, request, entry.storage_key, 'application/octet-stream', { 'Content-Disposition': contentDisposition(publishedFileName(entry.source_path)) })
}
