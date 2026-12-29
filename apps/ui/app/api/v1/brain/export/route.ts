import { actorFromContext } from '@/app/api/_auth/access'
import { brainReaderOf } from '@/app/api/_auth/brain-reader'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import * as engine from '@/lib/engine/client'
import { attachmentHeaders } from '@/lib/files/content-type'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

// The engine builds the ZIP for the person as its reader: a page they may not read is not in it.
export const GET = apiRoute(mobileApi.exportBrainPages, { auth: 'member' }, async ({ req, ctx }) => {
    const [conn, brainReader] = await Promise.all([getWorkspaceConnection(ctx.workspace.id), brainReaderOf(actorFromContext(ctx))])
    if (!(await engine.supportsBrainExport(conn))) throw new ApiError(409, refusal('brainExportEngineOutdated'))
    const res = await engine.fetchBrainExport({ ...conn, brainReader }, req.signal)
    if (!res.ok || !res.body) throw new Error(`rerun-engine GET /brain/export failed: ${res.status}`)
    return new Response(res.body, { headers: { ...attachmentHeaders('application/zip', 'brain-pages.zip'), 'Cache-Control': 'private, no-store' } })
})
