import { actorFromContext } from '@/app/api/_auth/access'
import { assertPermissionOnAgent } from '@/app/api/_auth/permissions'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { connectUrl, serviceKeyParam, requestingDesktop } from '@/app/api/v1/_lib/service-view'
import { appReturnBase } from '@/lib/oauth/app-return'
import { assertAppActivated } from '@/lib/services/team-activation'
import { mobileApi, type ConnectTarget } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// For a service already waiting on its sign-in: mints the ticket the in-app browser opens with.
export const POST = apiRoute(mobileApi.connectService, { auth: 'member' }, async ({ req, ctx, params }): Promise<ConnectTarget> => {
    await assertPermissionOnAgent(params.id, 'apps.connect', actorFromContext(ctx))
    await assertAppActivated(ctx.workspace.id, serviceKeyParam(params))
    return { url: connectUrl(req, ctx, params.id, serviceKeyParam(params)), returnUrl: appReturnBase(requestingDesktop(req)) }
})
