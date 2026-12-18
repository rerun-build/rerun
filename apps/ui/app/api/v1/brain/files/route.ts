import { listWorkspaceFilesAction } from '@/app/api/_actions/workspace-file.actions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// One folder of the shared folder; its files are read with readAgentFile in the shared scope.
export const GET = apiRoute(mobileApi.listSharedFiles, { auth: 'member' }, async ({ query }) => {
    const { entries, path } = await listWorkspaceFilesAction(query.path)
    return { path, entries: entries.map(({ name, type, size }) => ({ name, type, size })) }
})
