import { setConversationPin } from '@/app/api/_services/conversation-pins.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setConversationPin, { auth: 'member' }, async ({ ctx, body }) => ({ pins: await setConversationPin(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }, body) }))
