import { actorFromContext } from '@/app/api/_auth/access'
import { fileThread } from '@/app/api/_services/thread-folders.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.fileConversation, { auth: 'member' }, async ({ params, ctx, body }) => fileThread(params.id, params.conversationId, body.folderId, actorFromContext(ctx)))
