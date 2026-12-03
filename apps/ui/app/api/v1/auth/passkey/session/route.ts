import { authenticationResponseOf } from '@/app/api/v1/auth/_lib/passkey-assertion'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { signInWithPasskeyAlone } from '@/lib/auth/two-step/passkey-sign-in'
import { getBrand } from '@/lib/brand/server'
import { failure, type ErrorCode } from '@/lib/i18n/action-error'
import { createSessionlessClient } from '@/supabase/server'
import { isWhiteLabel, mobileApi, type RaisedSession } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

function refused(status: number, code: ErrorCode): Response {
    const { error } = failure(code)
    return Response.json({ error, code }, { status })
}

// The app's sign-in by a passkey alone, second half: the device's signed answer names the account, the
// hub checks it, then opens its session at aal2 and hands it over.
export const POST = apiRoute(mobileApi.signInWithPasskeyAlone, { auth: 'public' }, async ({ body }): Promise<RaisedSession | Response> => {
    if (isWhiteLabel(await getBrand())) return refused(400, 'passkeySignInRefused')
    const result = await signInWithPasskeyAlone(createSessionlessClient(), authenticationResponseOf(body.assertion)).catch(err => {
        console.warn('[passkey-sign-in] app sign-in failed', err)
        return { ok: false as const, reason: 'failed' as const }
    })
    if (result.ok) return { session: result.session }
    if (result.reason === 'too_many') return refused(429, 'backupCodeTooManyTries')
    return refused(400, result.reason === 'refused' ? 'passkeySignInRefused' : 'passkeyRefused')
})
