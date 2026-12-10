import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { historyCursorSchema } from '@/lib/chat/history-filter'
import { listForemanConversations } from '@/lib/foreman/conversation'
import { conversationListLimitOf, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listForemanConversations, { auth: 'member' }, async ({ ctx, query }) => listForemanConversations(ctx, { before: historyCursorSchema.parse(query.before), limit: conversationListLimitOf(query.limit), with: query.with || undefined }))
