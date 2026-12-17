import { startAntigravitySignIn } from '@/app/api/_services/antigravity-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mintAntigravitySignIn } from '@/lib/engine/sign-in-ticket'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The machine starts Google's sign-in and keeps it ten minutes: the ticket names that session, sealed
// to this person and this workspace. The app opens the link, then sends the code Google shows to finish.
export const POST = apiRoute(mobileApi.startAntigravitySignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx }) =>
    answeringConnectionErrors(async () => {
        const start = await signInStep(() => startAntigravitySignIn(ctx.workspace.id))
        return { ticket: mintAntigravitySignIn(ctx.userId, ctx.workspace.id, start), verificationUrl: start.verificationUrl, expiresAt: start.expiresAt }
    })
)
