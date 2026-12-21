import { actorFromContext } from '@/app/api/_auth/access'
import { addTestedVaultMcp } from '@/app/api/_services/vault-install.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { toVaultItemAddedView } from '@/app/api/v1/_lib/vault-view'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A server of one's own: dialed once added, unless it waits on the browser sign-in the app then runs.
export const POST = apiRoute(mobileApi.addVaultMcpServer, { auth: 'member' }, async ({ ctx, body }) => {
    const { item } = await addTestedVaultMcp({ name: body.name, url: body.url, headers: body.headers, agentIds: body.agentIds }, actorFromContext(ctx))
    return toVaultItemAddedView(item)
})
