import { actorFromContext } from '@/app/api/_auth/access'
import { addVaultService } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toVaultAddResultView } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// An app added to the Vault: keyed at once when its key came with it, else left to sign in.
export const POST = apiRoute(mobileApi.addVaultService, { auth: 'member' }, async ({ ctx, params, body }) => {
    return toVaultAddResultView(await addVaultService({ slug: params.slug, values: body.values, authMethodId: body.authMethodId, agentIds: body.agentIds }, actorFromContext(ctx)))
})
