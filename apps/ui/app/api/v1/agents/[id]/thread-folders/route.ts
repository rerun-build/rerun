import { actorFromContext } from '@/app/api/_auth/access'
import { createThreadFolder, listThreadFolders } from '@/app/api/_services/thread-folders.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listThreadFolders, { auth: 'member' }, async ({ params, ctx }) => listThreadFolders(params.id, actorFromContext(ctx)))

export const POST = apiRoute(mobileApi.createThreadFolder, { auth: 'member' }, async ({ params, ctx, body }) => createThreadFolder(params.id, body, actorFromContext(ctx)))
