import { actorFromContext } from '@/app/api/_auth/access'
import { setVaultEntryAskBeforeWriting } from '@/app/api/_services/vault.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// "Ask before posting" on an entry of the Vault that has an MCP server.
export const POST = apiRoute(mobileApi.setVaultEntryApproval, { auth: 'member' }, async ({ ctx, params, body }) => {
    await setVaultEntryAskBeforeWriting(params.id, body.askBeforeWriting, actorFromContext(ctx))
})
