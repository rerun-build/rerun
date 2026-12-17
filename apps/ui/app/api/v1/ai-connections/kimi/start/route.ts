import { startKimiSignIn } from '@/app/api/_services/kimi-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mintKimiSignIn } from '@/lib/engine/sign-in-ticket'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The machine starts Kimi's sign-in and keeps it half an hour: the ticket names that session, sealed to
// this person and this workspace. The app shows the code and opens the link, then polls until it is approved.
export const POST = apiRoute(mobileApi.startKimiSignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx }) =>
    answeringConnectionErrors(async () => {
        const start = await signInStep(() => startKimiSignIn(ctx.workspace.id))
        return { ticket: mintKimiSignIn(ctx.userId, ctx.workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    })
)
