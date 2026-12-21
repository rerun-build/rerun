import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { appPlatformOf } from '@/app/api/v1/_lib/client-platform'
import { getStoreBilling } from '@rerun/cloud/billing.server'
import { mobileApi, storeProviderOf } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// What the app may sell this workspace through the store it was installed from, and what it holds.
// Open to every member, so the app can tell a member to ask an admin rather than meeting a 403.
export const GET = apiRoute(mobileApi.getStoreBilling, { auth: 'member' }, async ({ req, ctx }) => getStoreBilling(req, ctx, storeProviderOf(appPlatformOf(req))))
