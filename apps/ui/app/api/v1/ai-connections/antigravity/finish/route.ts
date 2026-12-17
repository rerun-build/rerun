import { finishAntigravitySignIn, openedAntigravitySignIn } from '@/app/api/_services/antigravity-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The code Google showed goes to the machine's own sign-in, which creates the connection there: no token
// ever reaches the hub or the phone. A ticket past its life is a sign-in the machine let go of too.
export const POST = apiRoute(mobileApi.finishAntigravitySignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx, body }) => {
    const signInId = await signInStep(async () => openedAntigravitySignIn(body.ticket, ctx.userId, ctx.workspace.id))
    return answeringConnectionErrors(async () => ({ connectionId: await finishAntigravitySignIn(ctx.workspace.id, { signInId, code: body.code, connectionId: body.connectionId, name: body.name }) }))
})
