import { runCoworkerRoutine } from '@/app/api/_services/coworker-details.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import { ENGINE_PATH_ID } from '@/app/api/v1/_lib/path-ids'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A trigger runs on its webhook, with the payload its caller sends: only a scheduled task runs from here.
export const POST = apiRoute(mobileApi.runAgentRoutine, { auth: 'member' }, async ({ ctx, params }) => {
    if (params.kind !== 'schedule' || !ENGINE_PATH_ID.test(params.slug)) throw new ApiError(404, refusal('routineNotFound'))
    return runCoworkerRoutine(ctx, params.id, params.slug)
})
