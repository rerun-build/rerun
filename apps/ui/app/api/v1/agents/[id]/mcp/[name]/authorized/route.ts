import { actorFromContext } from '@/app/api/_auth/access'
import { vaultSignInEntry } from '@/app/api/_services/mcp-sign-in.service'
import { claimParkedSignIn, finishParkedSignIn } from '@/app/api/_services/oauth-claim.service'
import { claimVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A server registered outside the catalog has no registry entry to flip: claiming writes the token on
// the Box, which is the whole answer. An entry of the Vault keeps its own, for every coworker it is lent to.
export const POST = apiRoute(mobileApi.claimMcpSignIn, { auth: 'member' }, async ({ ctx, params, body }) => {
    const actor = actorFromContext(ctx)
    const entry = await vaultSignInEntry(params.id, params.name, actor)
    if (entry) return claimVaultSignIn(entry.id, body.claim, { actor, activate: true })
    const parked = await claimParkedSignIn(body.claim, { agentId: params.id, workspaceId: ctx.workspace.id, userId: ctx.userId })
    if (parked.kind !== 'mcp' || parked.serverName !== params.name) throw new ApiError(409, refusal('signInForAnotherServer'))
    await finishParkedSignIn(params.id, actor, parked)
})
