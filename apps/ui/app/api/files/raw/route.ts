import { resolveFilesBase } from '@/app/api/files/_lib/files-base'
import * as engine from '@/lib/engine/client'
import { rawFileHeaders } from '@/lib/files/content-type'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

const RANGE_HEADERS = ['Accept-Ranges', 'Content-Range', 'Content-Length'] as const

function pickHeaders(res: Response, names: readonly string[]): Record<string, string> {
    return Object.fromEntries(names.flatMap(name => {
        const value = res.headers.get(name)
        return value === null ? [] : [[name, value]]
    }))
}

async function read(req: Request) {
    try {
        const target = await resolveFilesBase(new URL(req.url))
        if (target instanceof Response) return target
        const { conn, base, path } = target

        const res = await engine.fetchRawFile(conn, base, path, req.headers.get('range'))
        if (res.status === 416) {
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
                'Cache-Control': 'private, max-age=60',
            },
        })
    } catch (err) {
        console.error('[files/raw] failed', new URL(req.url).search, err)
        return Response.json({ error: err instanceof Error ? err.message : 'Failed to read file' }, { status: 500 })
    }
}

export const GET = withQueryWorkspace(read)
