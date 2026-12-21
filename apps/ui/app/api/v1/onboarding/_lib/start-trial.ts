import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { ApiError } from '@/app/api/v1/_lib/api-route'
import { appPlatformOf } from '@/app/api/v1/_lib/client-platform'
import { clientBuysInStore } from '@/app/api/v1/_lib/legacy-client'
import { isSubscriptionEntitled } from '@/ee/lib/billing/entitlement'
import { storeSells } from '@/ee/lib/billing/store/catalog'
import { ENGINE_WAITLIST_MESSAGE, startCardlessTrial } from '@/ee/services/billing'
import { mergeForeman } from '@/lib/foreman/profile'
import { isManagedWorkspace } from '@/lib/workspace/managed'
import { BILLING_ENABLED } from '@rerun/cloud/billing'
import { storeProviderOf, type ForemanTrialResult } from '@rerun/contracts'

// The trial the app starts once the questions are answered. Where this hub sells through the app's
// store, the trial is the store's, behind its payment sheet: a build that sells opens its paywall, an
// older one shows the workspace as one the web takes further. Elsewhere it starts without a card,
// whatever the arm of the trial test. The answer only says whether the workspace is now on.
export async function startAppTrial({ req, ctx }: { req: Request; ctx: WorkspaceContext }): Promise<ForemanTrialResult> {
    // A self-hosted install sells nothing: every workspace is on from its first minute, and there is
    // no Stripe to start a trial on.
    if (!BILLING_ENABLED) return { entitled: true }
    const platform = appPlatformOf(req)
    const alreadyOn = isSubscriptionEntitled(ctx.workspace.subscription_status)
    // Its organization decides whether it is on: there is no trial to start.
    if (isManagedWorkspace(ctx.workspace)) return { entitled: alreadyOn }
    // A build too old to sell keeps the trial without a card until MOBILE_*_MIN_BUILD retires it.
    if (!alreadyOn && storeSells(storeProviderOf(platform)) && clientBuysInStore(req)) return { entitled: false, purchaseRequired: true }
    let entitled: boolean
    try {
        entitled = await startCardlessTrial(platform)
    } catch (err) {
        const message = err instanceof Error ? err.message : ''
        if (message === ENGINE_WAITLIST_MESSAGE) throw new ApiError(409, { error: message, code: 'engineWaitlist' })
        throw err
    }
    if (entitled && !alreadyOn) await mergeForeman(ctx, { trialStartedIn: platform })
    return { entitled }
}
