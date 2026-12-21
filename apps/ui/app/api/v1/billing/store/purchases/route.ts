import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { recordStorePurchase } from '@rerun/cloud/billing.server'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A purchase or a restore from the app: the store's transaction, verified with the store and applied
// to the caller's workspace by someone who runs its billing.
export const POST = apiRoute(mobileApi.postStorePurchase, { auth: { permission: 'workspace.billing' } }, async ({ ctx, body }) => recordStorePurchase(ctx, body))
