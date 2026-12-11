import { setAgentSmartRouting } from '@/app/api/_services/agent-model.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const PUT = apiRoute(mobileApi.setAgentSmartRouting, { auth: 'member' }, async ({ ctx, params, body }) => {
    await setAgentSmartRouting(ctx, params.id, body.on)
})
