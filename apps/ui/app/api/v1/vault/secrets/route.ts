import { actorFromContext } from '@/app/api/_auth/access'
import { addVaultSecret } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toVaultItemAddedView } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A key of a service outside the catalog: its value is never shown again.
export const POST = apiRoute(mobileApi.addVaultSecret, { auth: 'member' }, async ({ ctx, body }) => toVaultItemAddedView(await addVaultSecret(body, actorFromContext(ctx))))
