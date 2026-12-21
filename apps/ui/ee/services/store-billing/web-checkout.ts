import 'server-only'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { ApiError } from '@/app/api/v1/_lib/api-route'
import { appPlatformOf } from '@/app/api/v1/_lib/client-platform'
import { actionLinkUrl } from '@/ee/lib/billing/action-link'
import { isStoreBilled } from '@/ee/lib/billing/ownership'
import { isLifetimePlan } from '@/ee/lib/billing/plans'
import { refuseWithoutBilling } from '@/ee/lib/billing/selling'
import { storeWebCheckoutAllowed } from '@/ee/lib/billing/store/web-checkout'
import { getAppOrigin } from '@/lib/app-origin'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { storeProviderOf, type StoreWebCheckout } from '@rerun/contracts'

const NOT_OFFERED = 'The web checkout is not offered here.'

// The signed link (`/go`) the app opens in the browser to pay on the web, beside the store's purchase:
// the plan through the web's checkout, or the web's credit packs. United States only. A plan the store
// bills is never sold a second one, and a workspace with no plan of its own to buy is sold nothing.
export async function storeWebCheckoutUrl(req: Request, ctx: WorkspaceContext, target: 'plan' | 'credit'): Promise<StoreWebCheckout> {
    refuseWithoutBilling()
    if (!storeWebCheckoutAllowed(req, storeProviderOf(appPlatformOf(req)))) throw new ApiError(404, NOT_OFFERED)
    if (isManagedWorkspace(ctx.workspace) || isLifetimePlan(ctx.workspace)) throw new ApiError(404, NOT_OFFERED)
    if (target === 'plan' && isStoreBilled(ctx.workspace)) throw new ApiError(404, NOT_OFFERED)
    return { url: actionLinkUrl(await getAppOrigin(), target === 'plan' ? 'checkout' : 'credit', ctx.userId, ctx.workspace.id) }
}
