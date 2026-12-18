import { listWorkspaceTablesAction } from '@/app/api/_actions/workspace-db.actions'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The tables of the database the workspace's coworkers share.
export const GET = apiRoute(mobileApi.listSharedTables, { auth: 'member' }, async () => {
    const listed = await listWorkspaceTablesAction()
    if (!listed.success) throw new ApiError(503, listed.error ?? 'Could not read the tables')
    return { tables: listed.tables }
})
