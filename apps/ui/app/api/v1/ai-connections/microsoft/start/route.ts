import { startMicrosoftSignIn } from '@/app/api/_services/microsoft-sign-in.service'
import { answeringConnectionErrors, signInStep } from '@/app/api/v1/_lib/ai-connection-errors'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { mintMicrosoftSignIn } from '@/lib/engine/sign-in-ticket'
import { mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The machine starts Microsoft's device code sign-in and keeps it fifteen minutes: the ticket names that
// session, sealed to this person and this workspace. The person types `userCode` on `verificationUrl` in
// their own browser; the machine polls for the approval and makes the connection.
export const POST = apiRoute(mobileApi.startMicrosoftSignIn, { auth: { permission: 'ai.providers' } }, async ({ ctx, body }) =>
    answeringConnectionErrors(async () => {
        const start = await signInStep(() => startMicrosoftSignIn(ctx.workspace.id, { connectionId: body.connectionId }))
        return { ticket: mintMicrosoftSignIn(ctx.userId, ctx.workspace.id, start), userCode: start.userCode, verificationUrl: start.verificationUrl, pollIntervalMs: start.pollIntervalMs, expiresAt: start.expiresAt }
    })
)
