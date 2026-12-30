import { actorFromContext } from '@/app/api/_auth/access'
import { removeOwnMcpServer } from '@/app/api/_services/custom-mcp.service'
import { mcpSignInServer } from '@/app/api/_services/mcp-sign-in.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { toMcpServerView } from '@/app/api/v1/_lib/service-view'
import { refusal } from '@/lib/i18n/action-error'
import { mobileApi, type McpServerView } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The server a coworker asks to be signed in to. Read again on every call: the coworker registers it
// moments before asking.
export const GET = apiRoute(mobileApi.getMcpServer, { auth: 'member' }, async ({ ctx, params }): Promise<McpServerView> => {
    const found = await mcpSignInServer(params.id, params.name, actorFromContext(ctx))
    if (!found) throw new ApiError(404, refusal('mcpServerNotFound', { name: params.name }))
    return toMcpServerView(found.server, found.status)
})

// The token goes with the server, so adding it again asks for a fresh sign-in.
export const DELETE = apiRoute(mobileApi.removeMcpServer, { auth: 'member' }, async ({ ctx, params }) => {
    if (!(await removeOwnMcpServer(params.id, params.name, actorFromContext(ctx)))) throw new ApiError(404, refusal('mcpServerNotFound', { name: params.name }))
})
