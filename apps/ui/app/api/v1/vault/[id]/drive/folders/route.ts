import { actorFromContext } from '@/app/api/_auth/access'
import { browseVaultDriveFolders } from '@/app/api/_services/vault-drive-scope.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The folders of a Google Drive account, to choose the ones it is held to: under `parent` (none: My
// Drive), or those whose name holds `q`.
export const GET = apiRoute(mobileApi.listVaultDriveFolders, { auth: 'member' }, async ({ ctx, params, query }) => browseVaultDriveFolders(params.id, query, actorFromContext(ctx)))
