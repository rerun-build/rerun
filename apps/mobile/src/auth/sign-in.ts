import { mobileApi, signInRefusalSchema, type Me, type PhoneChannel, type PhoneCodeRequest } from '@rerun/contracts'

import { ApiError, hub } from '@/api/client'
import { supabase } from '@/auth/supabase'

export const CODE_LENGTH = 6

export type CodeMethod = 'phone' | 'email'

export type SignInMethod = CodeMethod | 'password'

// `reason` (with the `method` the code went by) picks the sentence the screen shows in the app's
// language; `message` is the English one, shown as it is for a reason the app does not know yet.
export class SignInError extends Error {
    constructor(
        message: string,
        readonly reason: string,
        readonly retryAfterSeconds?: number,
        readonly method?: SignInMethod
    ) {
        super(message)
        this.name = 'SignInError'
    }
}

const OFFLINE = new SignInError('We could not reach Rerun. Check your connection and try again.', 'network')

const UNREADABLE_INPUT: Record<SignInMethod, SignInError> = {
    phone: new SignInError('Enter a valid mobile number.', 'invalid_number', undefined, 'phone'),
    email: new SignInError('Enter a valid email', 'invalid_email', undefined, 'email'),
    password: new SignInError('Wrong email or password.', 'wrong_password', undefined, 'password'),
}

const failed = () => new SignInError('Something went wrong. Try again.', 'generic')

// An answer of the hub this build's schema cannot read. Told by its name: the app holds zod only
// through @rerun/contracts.
const isUnreadableAnswer = (error: unknown) => error instanceof Error && error.name === 'ZodError'

// Only a call that got no answer is a connection problem: a hub that answered without a refusal the
// app can read still turned down what was typed (400) or failed on its side, and one whose answer
// this build cannot read did answer.
async function hubCall<T>(method: SignInMethod, call: () => Promise<T>): Promise<T> {
    try {
        return await call()
    } catch (error) {
        if (isUnreadableAnswer(error)) throw failed()
        if (!(error instanceof ApiError)) throw OFFLINE
        const refusal = signInRefusalSchema.safeParse(error.body)
        if (refusal.success) throw new SignInError(refusal.data.error, refusal.data.reason, refusal.data.retryAfterSeconds, method)
        if (error.status === 400) throw UNREADABLE_INPUT[method]
        throw failed()
    }
}

export async function sendPhoneCode(request: PhoneCodeRequest): Promise<PhoneChannel> {
    const { channel } = await hubCall('phone', () => hub(mobileApi.sendPhoneCode, { body: request }))
    return channel
}

// The hub answers `too_many` for too many codes sent and for too many tries at one: here it is the tries.
const triesRefusal = (failure: unknown) => (failure instanceof SignInError && failure.reason === 'too_many' ? new SignInError(failure.message, 'too_many_tries', failure.retryAfterSeconds, 'phone') : failure)

// Returns whether the number had no account yet: this sign-in created it.
export async function signInWithPhone(request: PhoneCodeRequest, code: string): Promise<boolean> {
    const { created, session } = await hubCall('phone', () => hub(mobileApi.signInWithPhone, { body: { ...request, code } })).catch(failure => {
        throw triesRefusal(failure)
    })
    await openSession(session)
    return created
}

async function openSession(session: { accessToken: string; refreshToken: string }): Promise<void> {
    const { error } = await supabase.auth.setSession({ access_token: session.accessToken, refresh_token: session.refreshToken })
    if (error) throw new SignInError('We could not open your session. Try again.', 'session')
}

// Offered only by an organization's server that allows it: the hub checks the account each time.
export async function signInWithPassword(email: string, password: string): Promise<void> {
    const { session } = await hubCall('password', () => hub(mobileApi.signInWithPassword, { body: { email, password } }))
    await openSession(session)
}

// The code of a forgotten password is checked by the hub with the new password. The code proves the
// address, so the session opens even when the password could not be saved: `notSaved` says why (an
// account with two-step verification goes through its second step first).
export async function resetPassword(email: string, code: string, password: string): Promise<{ notSaved: string | null }> {
    const { saved, reason, session } = await hubCall('password', () => hub(mobileApi.resetPassword, { body: { email, code, password } }))
    await openSession(session)
    return { notSaved: saved ? null : (reason ?? 'unavailable') }
}

// The hub mails a code still good again rather than let Supabase void it, or opens the account of a new
// address; in that second case the code comes from Supabase itself.
export async function sendEmailCode(email: string): Promise<void> {
    const { mailed } = await hubCall('email', () => hub(mobileApi.sendEmailCode, { body: { email } }))
    if (mailed) return
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
    if (error?.status === 429) throw new SignInError('Too many codes asked for this address. Try again later.', 'rate_limited', undefined, 'email')
    if (error) throw new SignInError('We could not send your code. Try again.', 'unavailable', undefined, 'email')
}

export async function signInWithEmail(email: string, code: string): Promise<void> {
    const { error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
    if (error) throw new SignInError('This code is wrong or has expired.', 'wrong_code', undefined, 'email')
}

export async function bootstrap(accessToken: string): Promise<Me> {
    return hub(mobileApi.bootstrap, { accessToken })
}
