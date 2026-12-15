import { actorFromContext } from '@/app/api/_auth/access'
import { createBox } from '@/app/api/_services/box.service'
import { listBoxes, readBox } from '@/app/api/_services/space.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { AppError } from '@/lib/i18n/action-error'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listBoxes, { auth: 'member' }, async ({ ctx }) => listBoxes(actorFromContext(ctx)))

// The web board's own creation: the Box lands next to the others, under a name no other Box has.
export const POST = apiRoute(mobileApi.createBox, { auth: 'member' }, async ({ ctx, body }) => {
    const actor = actorFromContext(ctx)
    const created = await createBox({ workspaceId: ctx.workspace.id, userId: ctx.userId, actor, name: body.name })
    if (!created.ok) throw created.code ? new AppError(created.code, created.params) : new Error(created.error)
    return readBox(actor, created.spaceId)
})
