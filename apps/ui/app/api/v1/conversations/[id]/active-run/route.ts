import { assertSessionInWorkspace } from '@/app/api/_auth/access'
import { findSessionRunState } from '@/app/api/_services/chat.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.getActiveRun, { auth: 'member' }, async ({ params }) => {
    await assertSessionInWorkspace(params.id)
    return findSessionRunState(params.id)
})
