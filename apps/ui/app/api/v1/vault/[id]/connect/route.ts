import { actorFromContext } from '@/app/api/_auth/access'
import { startVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.connectVaultEntry, { auth: 'member' }, async ({ req, ctx, params }) => {
    return startVaultSignIn(req, params.id, actorFromContext(ctx))
})
