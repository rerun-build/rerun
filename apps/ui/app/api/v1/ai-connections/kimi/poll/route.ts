import { openedKimiSignIn, pollKimiSignIn } from '@/app/api/_services/kimi-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app polls this until the person has approved the code on kimi.ai; the machine stores the
// connection on the poll that finds it approved, so the tokens never leave it.
export const POST = apiRoute(mobileApi.pollKimiSignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx, body }) => {
    const opened = await signInStep(async () => openedKimiSignIn(body.ticket, ctx.userId, ctx.workspace.id))
    return answeringConnectionErrors(() => pollKimiSignIn(ctx.workspace.id, { signInId: opened.signInId, connectionId: body.connectionId, name: body.name ?? opened.name }))
})
