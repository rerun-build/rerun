import { actorFromContext } from '@/app/api/_auth/access'
import { listCustomMcpServers } from '@/app/api/_services/custom-mcp.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toMcpServerView } from '@/app/api/v1/_lib/service-view'
import { mobileApi, type McpServerView } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The servers the coworker registered outside the catalog and the Vault, with their live status: the
// app lists them next to its apps, so one the coworker added itself can be signed in again or removed.
export const GET = apiRoute(mobileApi.listAgentMcpServers, { auth: 'member' }, async ({ ctx, params }): Promise<McpServerView[]> => {
    const servers = await listCustomMcpServers(params.id, actorFromContext(ctx))
    return servers.map(({ server, status }) => toMcpServerView(server, status))
})
