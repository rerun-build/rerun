import { forkConversationMessage } from '@/app/api/_services/conversation-fork.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.forkConversationMessage, { auth: 'member' }, async ({ params }) => forkConversationMessage(params.id, params.messageId))
