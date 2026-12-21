import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { storeWebCheckoutUrl } from '@rerun/cloud/billing.server'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The signed link to pay on the web beside the store's purchase, in the United States only.
export const GET = apiRoute(mobileApi.getStoreWebCheckout, { auth: { permission: 'workspace.billing' } }, async ({ req, ctx, query }) => storeWebCheckoutUrl(req, ctx, query.target))
