import { actorFromContext } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { getCustomMcpServer } from '@/app/api/_services/custom-mcp.service'
import { vaultSignInEntry } from '@/app/api/_services/mcp-sign-in.service'
import { startVaultSignIn } from '@/app/api/_services/vault-connect.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import { mcpConnectUrl, requestingDesktop } from '@/app/api/v1/_lib/service-view'
import { appReturnBase } from '@/lib/oauth/app-return'
import { mobileApi, type ConnectTarget } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// Mints the ticket the in-app browser opens the server's sign-in with. An entry of the Vault answers to the
// Vault's own rule, not to the coworker's: a member signs one in from the Chief of Staff's chat too.
export const POST = apiRoute(mobileApi.connectMcpServer, { auth: 'member' }, async ({ req, ctx, params }): Promise<ConnectTarget> => {
    const actor = actorFromContext(ctx)
    const entry = await vaultSignInEntry(params.id, params.name, actor)
    if (entry) return startVaultSignIn(req, entry.id, actor)
    await assertPermissionOnAgent(params.id, 'apps.connect', actor)
    const found = await getCustomMcpServer(params.id, params.name, actor)
    if (!found) throw new ApiError(404, refusal('mcpServerNotFound', { name: params.name }))
    if (!found.server.signInUrl) throw new ApiError(409, refusal('mcpNoSignInHere', { name: found.server.displayName }))
    return { url: mcpConnectUrl(req, ctx, params.id, params.name), returnUrl: appReturnBase(requestingDesktop(req)) }
})
