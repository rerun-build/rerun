import { actorFromContext } from '@/app/api/_auth/access'
import { claimVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The sign-in the phone ran, claimed for its entry, which turns active at once.
export const POST = apiRoute(mobileApi.claimVaultSignIn, { auth: 'member' }, async ({ ctx, params, body }) => {
    await claimVaultSignIn(params.id, body.claim, { actor: actorFromContext(ctx), activate: true })
})
