import { listCoworkerRoutines } from '@/app/api/_services/coworker-details.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { routineForClient } from '@/app/api/v1/_lib/legacy-client'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listAgentRoutines, { auth: 'member' }, async ({ req, ctx, params }) => {
    const { routines } = await listCoworkerRoutines(ctx, params.id)
    return { routines: routines.map(routine => routineForClient(req, routine)) }
})
