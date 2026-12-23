import { actorFromContext } from '@/app/api/_auth/access'
import { setVaultDriveScope } from '@/app/api/_services/vault-drive-scope.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The folders a Google Drive account is held to, or the whole Drive (`folders: null`).
export const POST = apiRoute(mobileApi.setVaultDriveScope, { auth: 'member' }, async ({ ctx, params, body }) => {
    await setVaultDriveScope(params.id, body.folders, actorFromContext(ctx))
})
