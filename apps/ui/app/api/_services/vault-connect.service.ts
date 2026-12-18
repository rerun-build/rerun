import type { Actor } from '@/app/api/_auth/access'
import { claimParkedSignIn } from '@/app/api/_services/oauth-claim.service'
import { assertCanAdd, markVaultEntryAuthorized, vaultContext } from '@/app/api/_services/vault.service'
import { connectVaultComposio, connectVaultManaged, discardVaultComposioAccount } from '@/app/api/_services/vault-sign-in.service'
import { requestingDesktop, vaultConnectUrl } from '@/app/api/v1/_lib/service-view'
import { ApiError } from '@/lib/api-error'
import { getVaultItem, putVaultToken } from '@/lib/engine/vault-client'
import { AppError, refusal } from '@/lib/i18n/action-error'
import { engineClientSecret } from '@/lib/mcp-oauth'
import { appReturnBase } from '@/lib/oauth/app-return'
import type { ConnectTarget } from '@rerun/contracts'

// A Vault entry signed in from an app (the desktop's, the phone's) through the system browser, which
// carries no session: a ticket stands in for it there, and the token comes back to the app, which
// claims it for the entry it started the sign-in for.

export async function startVaultSignIn(req: Request, itemId: string, actor?: Actor): Promise<ConnectTarget> {
    const { actor: member, conn } = await vaultContext(actor)
    await assertCanAdd(member)
    const item = await getVaultItem(conn, itemId)
    if (!item.oauth && !item.managed && !item.composio) throw new AppError('vaultEntryOtherServer')
    if (member.kind !== 'user') throw new AppError('authorizationFailed')
    return { url: vaultConnectUrl(req, member, item.id), returnUrl: appReturnBase(requestingDesktop(req)) }
}

// The token the callback parked, claimed by the member who started the sign-in, lands on the entry it
// was started for. A managed or Composio sign-in turns it active right here; an MCP one, once its
// token is stored, only when `activate` asks (the desktop turns it active through the Vault's own
// action after).
export async function claimVaultSignIn(itemId: string, claim: string, { actor, activate = false }: { actor?: Actor; activate?: boolean } = {}): Promise<void> {
    const ctx = await vaultContext(actor)
    const { actor: member, conn } = ctx
    await assertCanAdd(member)
    if (member.kind !== 'user') throw new AppError('authorizationFailed')
    const item = await getVaultItem(conn, itemId)
    const parked = await claimParkedSignIn(claim, { agentId: '', workspaceId: member.workspaceId, userId: member.userId })
    // The row names the entry it was parked for: it never connects another one of the workspace.
    if (parked.kind === 'composio') {
        try {
            if (parked.key !== item.id) throw new ApiError(409, refusal('signInForAnotherServer'))
            await connectVaultComposio(ctx, item.id, parked.connectedAccountId)
        } catch (err) {
            // The row is spent: no other claim can finish this sign-in.
            await discardVaultComposioAccount({ workspaceId: member.workspaceId, itemId: parked.key, connectedAccountId: parked.connectedAccountId })
            throw err
        }
        return
    }
    if (parked.kind === 'managed' && parked.key === item.id) {
        await connectVaultManaged(ctx, item.id, parked.provider, parked.token, parked.email)
        return
    }
    if (parked.kind !== 'mcp' || !item.oauth || parked.serverName !== item.oauth.serverName || parked.mcpUrl !== item.oauth.url) throw new ApiError(409, refusal('signInForAnotherServer'))
    await putVaultToken(conn, item.id, parked.serverName, { ...parked.token, clientSecret: engineClientSecret({ ...parked.token, mcpUrl: item.oauth.url }) })
    if (activate) await markVaultEntryAuthorized(item.id, member)
}
