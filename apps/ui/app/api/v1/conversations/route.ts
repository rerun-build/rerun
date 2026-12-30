import { listWorkspaceConversations } from '@/app/api/_services/workspace-conversations.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { historyCursorSchema } from '@/lib/chat/history-filter'
import { conversationListLimitOf, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listWorkspaceConversations, { auth: 'member' }, async ({ ctx, query }) => listWorkspaceConversations(ctx, { before: historyCursorSchema.parse(query.before), limit: conversationListLimitOf(query.limit) }))
