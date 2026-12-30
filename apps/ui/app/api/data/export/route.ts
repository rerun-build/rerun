import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { AccessDeniedError } from '@/app/api/_auth/access'
import { requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import * as engine from '@/lib/engine/client'
import { attachmentHeaders } from '@/lib/files/content-type'
import { rowFilterSchema } from '@rerun/contracts'
import { z } from 'zod'
import { withQueryWorkspace } from '@/lib/workspace/query-workspace'

async function read(req: Request) {
    try {
        const url = new URL(req.url)
        const agentId = url.searchParams.get('agentId')
        const shared = url.searchParams.get('scope') === 'shared'
        const table = url.searchParams.get('table')
        const format = url.searchParams.get('format') === 'json' ? 'json' : 'csv'
        const sort = url.searchParams.get('sort') ?? undefined
        const dir = url.searchParams.get('dir') === 'desc' ? 'desc' : url.searchParams.get('dir') === 'asc' ? 'asc' : undefined
        const q = url.searchParams.get('q') ?? undefined
        const rawWhere = url.searchParams.get('where')
        const where = rawWhere ? z.array(rowFilterSchema).parse(JSON.parse(rawWhere)) : undefined

        if ((!agentId && !shared) || !table) {
            return Response.json({ error: 'Missing agentId or scope=shared, or missing table' }, { status: 400 })
        }

        if (shared) await requirePermission('brain.read')
        const { conn, base } = shared
            ? { conn: await requireWorkspaceConnection(), base: engine.SPACE_DATA_BASE }
            : await resolveAgentTarget(agentId!).then(t => ({ conn: t.conn, base: engine.agentDataBase(t.engineAgentId) }))
        const res = await engine.exportDbTable(conn, base, table, { format, sort, dir, q, where })
        if (!res.ok || !res.body) {
            return Response.json({ error: 'Export failed' }, { status: res.status === 404 ? 404 : 502 })
        }

        return new Response(res.body, {
            status: 200,
            headers: attachmentHeaders(format === 'json' ? 'application/json' : 'text/csv', `${table}.${format}`),
        })
    } catch (err) {
        if (err instanceof AccessDeniedError) return Response.json({ error: err.message, code: err.code }, { status: 403 })
        return Response.json({ error: err instanceof Error ? err.message : 'Failed to export table' }, { status: 500 })
    }
}

export const GET = withQueryWorkspace(read)
