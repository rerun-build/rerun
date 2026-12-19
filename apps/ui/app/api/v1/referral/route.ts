import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { referralViewFor } from '@rerun/cloud/billing.server'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Refer a friend, as the web shows it to a member who may manage the billing.
export const GET = apiRoute(mobileApi.getReferral, { auth: { permission: 'workspace.billing' } }, async ({ ctx }) => {
    const view = await referralViewFor(ctx.workspace, ctx.authUser)
    return view ?? Response.json({ error: 'This workspace cannot refer a friend.' }, { status: 404 })
})
