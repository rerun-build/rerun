import { actorFromContext } from '@/app/api/_auth/access'
import { attachVaultPaidAccount, detachVaultPaidAccount } from '@/app/api/_services/vault-apps.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { agentRef, paidAppOf, rowId, withPaidAppRefusal } from '@/app/api/v1/_lib/paid-app'
import { isLinkupSlug } from '@/lib/apps/registry'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// An account of the workspace lent to the coworker, with the app's connector if it had none: picking
// it is the coworker's whole sign-in. A coworker's Slack app is its own and is never lent.
export const PUT = apiRoute(mobileApi.lendPaidAppAccount, { auth: 'member' }, async ({ ctx, params }) =>
    withPaidAppRefusal(async () => {
        await attachVaultPaidAccount(await paidAppOf(params, isLinkupSlug), rowId(params.connectionId), agentRef(params.id), actorFromContext(ctx))
    })
)

// The coworker stops acting with the account, which stays connected; the connector goes with its last one.
export const DELETE = apiRoute(mobileApi.takeBackPaidAppAccount, { auth: 'member' }, async ({ ctx, params }) => {
    await detachVaultPaidAccount(await paidAppOf(params, isLinkupSlug), rowId(params.connectionId), agentRef(params.id), actorFromContext(ctx))
})
