import { markConversationUnread } from '@/app/api/_services/unseen-conversations.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.markConversationUnread, { auth: 'member' }, ({ ctx, params }) => markConversationUnread(ctx, params.id))
