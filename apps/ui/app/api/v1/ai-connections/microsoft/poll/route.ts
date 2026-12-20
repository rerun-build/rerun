import { openedMicrosoftSignIn, readMicrosoftSignIn } from '@/app/api/_services/microsoft-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app reads where the machine's sign-in stands until it is connected or failed: the machine polls
// Microsoft and makes the connection itself, so no token ever reaches the hub or the phone.
export const POST = apiRoute(mobileApi.pollMicrosoftSignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx, body }) => {
    const signInId = await signInStep(async () => openedMicrosoftSignIn(body.ticket, ctx.userId, ctx.workspace.id))
    return answeringConnectionErrors(async () => readMicrosoftSignIn(ctx.workspace.id, signInId))
})
