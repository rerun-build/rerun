import { AccessDeniedError } from '@/app/api/_auth/access'
import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { requirePermission } from '@/app/api/_auth/permissions'
import { resolveFilesBase } from '@/app/api/files/_lib/files-base'
import * as engine from '@/lib/engine/client'
import { attachmentHeaders } from '@/lib/files/content-type'
import { requireFeatureContext } from '@/lib/workspace/features.server'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

const RELAYED_REFUSALS = new Set([400, 404, 413])

async function engineError(res: Response): Promise<string | null> {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    return typeof body?.error === 'string' ? body.error : null
}

async function zip(req: Request) {
    try {
        const url = new URL(req.url)
        // A whole folder is the files screen's to take: a coworker's with its computer, the shared one with the Brain.
        const sharedFolder = !url.searchParams.get('agentId')
        await requireFeatureContext(sharedFolder ? 'brain' : 'computer')
        if (sharedFolder) await requirePermission('brain.read')
        const target = await resolveFilesBase(url)
        if (target instanceof Response) return target
        const { conn, base, path } = target

        // An engine without the route answers 404, which would read as a folder that is not there.
        if (!(await engine.supportsFolderZip(conn))) {
            return Response.json({ error: 'The machine of this workspace needs an update to download a folder.' }, { status: 409 })
        }

        const res = await engine.fetchFolderZip(conn, base, path, req.signal)
        if (!res.ok || !res.body) {
            const status = RELAYED_REFUSALS.has(res.status) ? res.status : 502
            return Response.json({ error: (await engineError(res)) ?? 'Failed to zip the folder' }, { status })
        }

        const folder = path.split('/').filter(part => part && part !== '.').pop() ?? 'files'
        return new Response(res.body, {
            headers: { ...attachmentHeaders('application/zip', `${folder}.zip`), 'Cache-Control': 'private, no-store' },
        })
    } catch (err) {
        if (err instanceof UnauthenticatedError) return Response.json({ error: 'Unauthorized' }, { status: 401 })
        if (err instanceof AccessDeniedError) return Response.json({ error: 'Forbidden' }, { status: 403 })
        if (err instanceof AuthorizationError) return Response.json({ error: 'Not found' }, { status: 404 })
        console.error('[files/zip] failed', new URL(req.url).search, err)
        return Response.json({ error: err instanceof Error ? err.message : 'Failed to zip the folder' }, { status: 500 })
    }
}

export const GET = withQueryWorkspace(zip)
