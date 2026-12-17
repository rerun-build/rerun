import { clearCoworkerErrors } from '@/app/api/_services/board-agents.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.clearCoworkerErrors, { auth: 'member' }, async ({ ctx, params }) => {
    await clearCoworkerErrors(ctx, params.id)
})
