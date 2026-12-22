import { errorMessage, type PhoneChannel, type PhoneCodeRequest } from '@rerun/contracts'

import { sendEmailCode, sendPhoneCode, SignInError } from '@/auth/sign-in'
import { track } from '@/lib/analytics'

const MESSAGE_LIMIT = 200

// The web's reasons: the hub's refusal as it named it, `client_error` for a call that broke before.
function failure(error: unknown): { reason: string; message?: string } {
    if (error instanceof SignInError) return { reason: error.reason }
    return { reason: 'client_error', message: errorMessage(error).slice(0, MESSAGE_LIMIT) }
}

// Every "Send by…" ends in `phone_verification_sent` or `phone_verification_failed`, as on the web:
// sent plus failed is every tap, a code held back by `too_soon` included.
export async function sendTrackedPhoneCode(request: PhoneCodeRequest): Promise<PhoneChannel> {
    try {
        const channel = await sendPhoneCode(request)
        track('phone_verification_sent', { channel, context: 'sign_in' })
        return channel
    } catch (error) {
        track('phone_verification_failed', { channel: request.channel, context: 'sign_in', country: request.country, ...failure(error) })
        throw error
    }
}

export async function sendTrackedEmailCode(email: string): Promise<void> {
    try {
        await sendEmailCode(email)
        track('email_verification_sent', {})
    } catch (error) {
        track('email_verification_failed', failure(error))
        throw error
    }
}
