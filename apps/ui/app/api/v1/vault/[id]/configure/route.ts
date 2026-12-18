import { actorFromContext } from '@/app/api/_auth/access'
import { reconfigureVaultService } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toVaultAddResultView } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The key of an entry typed (an app waiting for it), or typed again: tested before it is kept.
export const POST = apiRoute(mobileApi.configureVaultEntry, { auth: 'member' }, async ({ ctx, params, body }) => {
    return toVaultAddResultView(await reconfigureVaultService(params.id, body.values, body.authMethodId, actorFromContext(ctx)))
})
