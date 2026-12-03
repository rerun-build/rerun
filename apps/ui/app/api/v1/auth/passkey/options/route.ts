import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { passkeyAloneOptions } from '@/lib/auth/two-step/passkey-sign-in'
import { getBrand } from '@/lib/brand/server'
import { isWhiteLabel, mobileApi, type PasskeyOptions } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app's sign-in by a passkey alone, first half: the options of a WebAuthn sign-in that names no
// account. Null on an organization's address, where the app's passkeys do not work.
export const POST = apiRoute(mobileApi.passkeyAloneOptions, { auth: 'public' }, async (): Promise<PasskeyOptions> => {
    if (isWhiteLabel(await getBrand())) return { options: null }
    const { challenge, rpId, timeout, userVerification } = await passkeyAloneOptions()
    return { options: { challenge, rpId, timeout, userVerification } }
})
