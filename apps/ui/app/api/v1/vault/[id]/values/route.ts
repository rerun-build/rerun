import { actorFromContext } from '@/app/api/_auth/access'
import { replaceSecretValues } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// New values for the variables of a secret: its name, its variables and the coworkers holding it stay.
export const POST = apiRoute(mobileApi.replaceVaultValues, { auth: 'member' }, async ({ ctx, params, body }) => {
    await replaceSecretValues(params.id, body.values, actorFromContext(ctx))
})
