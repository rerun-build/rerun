import { cancelSessionRuns, finalizeSession } from '@/app/api/_services/conversation.service'
import { ApiError, apiRoute } from '@/app/api/v1/_lib/api-route'
import { refusal } from '@/lib/i18n/action-error'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// A run the engine did not confirm stopped may still be running: the app says so and follows it again,
// and the conversation stays working until its run ends.
export const POST = apiRoute(mobileApi.stopConversation, { auth: 'member' }, async ({ params }) => {
    const leftGoing = await cancelSessionRuns(params.id)
    if (leftGoing.length > 0) throw new ApiError(502, refusal('boxDidNotAnswer'))
    await finalizeSession(params.id, 'idle')
})
