import { readWorkspaceTableRowsAction } from '@/app/api/_actions/workspace-db.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.readSharedTable, { auth: 'member' }, async ({ params, query }) => {
    const rows = await readWorkspaceTableRowsAction(params.table, { offset: query.offset, limit: query.limit }).catch(() => null)
    if (!rows) throw new ApiError(404, 'Table not found')
    return rows
})
