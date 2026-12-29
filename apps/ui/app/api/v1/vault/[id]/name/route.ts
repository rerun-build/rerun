import { actorFromContext } from '@/app/api/_auth/access'
import { renameVaultEntry } from '@/app/api/_services/vault.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The name a newly connected account is given on the phone.
export const POST = apiRoute(mobileApi.renameVaultEntry, { auth: 'member' }, async ({ ctx, params, body }) => {
    await renameVaultEntry(params.id, body.name, actorFromContext(ctx))
})
