import { actorFromContext } from '@/app/api/_auth/access'
import { deleteThreadFolder, renameThreadFolder } from '@/app/api/_services/thread-folders.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PATCH = apiRoute(mobileApi.renameThreadFolder, { auth: 'member' }, async ({ params, ctx, body }) => renameThreadFolder(params.id, params.folderId, body.name, actorFromContext(ctx)))

export const DELETE = apiRoute(mobileApi.deleteThreadFolder, { auth: 'member' }, async ({ params, ctx }) => deleteThreadFolder(params.id, params.folderId, actorFromContext(ctx)))
