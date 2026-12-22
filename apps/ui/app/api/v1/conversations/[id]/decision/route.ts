import { readConversationDecision } from '@/app/api/_services/reply.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getConversationDecision, { auth: 'member' }, async ({ ctx, params }) => readConversationDecision(ctx, params.id))
