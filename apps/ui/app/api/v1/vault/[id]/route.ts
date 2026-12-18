import { actorFromContext } from '@/app/api/_auth/access'
import { deleteVaultEntry } from '@/app/api/_services/vault.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const DELETE = apiRoute(mobileApi.deleteVaultEntry, { auth: 'member' }, async ({ ctx, params }) => {
    await deleteVaultEntry(params.id, actorFromContext(ctx))
})
