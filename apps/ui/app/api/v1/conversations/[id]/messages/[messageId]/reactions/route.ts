import { setMessageReaction } from '@/app/api/_services/conversation-reactions.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setMessageReaction, { auth: 'member' }, async ({ params, body }) => ({ reactions: await setMessageReaction(params.id, params.messageId, body) }))
