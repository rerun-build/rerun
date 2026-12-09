import { setModelPin } from '@/app/api/_services/model-pins.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setModelPin, { auth: 'member' }, async ({ ctx, body }) => ({ pins: await setModelPin(ctx.supabase, { workspaceId: ctx.workspace.id, userId: ctx.userId }, body) }))
