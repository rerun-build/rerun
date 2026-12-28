import { actorFromContext } from '@/app/api/_auth/access'
import { addVaultApi } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toVaultItemAddedView } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// An API the coworkers call without a shell: its credentials are never shown again.
export const POST = apiRoute(mobileApi.addVaultApi, { auth: 'member' }, async ({ ctx, body }) => toVaultItemAddedView(await addVaultApi(body, actorFromContext(ctx))))
