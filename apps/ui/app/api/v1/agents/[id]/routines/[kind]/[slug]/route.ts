import { deleteCoworkerRoutine, getCoworkerRoutine, updateCoworkerRoutine } from '@/app/api/_services/coworker-details.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { routineForClient } from '@/app/api/v1/_lib/legacy-client'
import { refusal } from '@/lib/i18n/action-error'
import { ENGINE_PATH_ID } from '@/app/api/v1/_lib/path-ids'
import { mobileApi, routineKindSchema, type RoutineKind } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

function routineOf(params: { kind: string; slug: string }): { kind: RoutineKind; slug: string } {
    const kind = routineKindSchema.safeParse(params.kind)
    if (!kind.success || !ENGINE_PATH_ID.test(params.slug)) throw new ApiError(404, refusal('routineNotFound'))
    return { kind: kind.data, slug: params.slug }
}

export const GET = apiRoute(mobileApi.getAgentRoutine, { auth: 'member' }, async ({ req, ctx, params }) => {
    const { kind, slug } = routineOf(params)
    return routineForClient(req, await getCoworkerRoutine(ctx, params.id, kind, slug))
})

export const PATCH = apiRoute(mobileApi.setAgentRoutineEnabled, { auth: 'member' }, async ({ ctx, params, body }) => {
    const { kind, slug } = routineOf(params)
    await updateCoworkerRoutine(ctx, params.id, kind, slug, body)
})

export const DELETE = apiRoute(mobileApi.deleteAgentRoutine, { auth: 'member' }, async ({ ctx, params }) => {
    const { kind, slug } = routineOf(params)
    await deleteCoworkerRoutine(ctx, params.id, kind, slug)
})
