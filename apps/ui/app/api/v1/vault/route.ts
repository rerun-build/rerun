import { actorFromContext } from '@/app/api/_auth/access'
import { listVault } from '@/app/api/_services/vault.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { clientScopesOneDrive } from '@/app/api/v1/_lib/legacy-client'
import { toWorkspaceVault } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// "Vault and connectors": every entry of the workspace's Vault the member sees, and who holds each.
export const GET = apiRoute(mobileApi.listVault, { auth: 'member' }, async ({ ctx, req }) => {
    return toWorkspaceVault(await listVault(actorFromContext(ctx)), ctx.workspace.id, { scopesOneDrive: clientScopesOneDrive(req) })
})
