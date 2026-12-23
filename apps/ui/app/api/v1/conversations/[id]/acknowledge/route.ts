import { assertSessionInWorkspace } from '@/app/api/_auth/access'
import { clearSessionAlert } from '@/app/api/_services/chat.service'
import { copyToShippedForemanRow } from '@/lib/foreman/conversation'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const POST = apiRoute(mobileApi.acknowledgeConversation, { auth: 'member' }, async ({ params }) => {
    await assertSessionInWorkspace(params.id)
    if (await clearSessionAlert(params.id)) await copyToShippedForemanRow(params.id)
})
