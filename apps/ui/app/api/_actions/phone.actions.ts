'use server'

import { headers } from 'next/headers'
import { z } from 'zod'

import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { earliestMember } from '@/app/api/_auth/workspace-members'
import { type PhoneAccount } from '@/app/api/_services/phone-ownership.service'
import { completePhoneChange, completePhoneSignIn, startPhoneChange, startPhoneSignIn, type SessionTokens } from '@/app/api/_services/phone-sign-in.service'
import { callerIp } from '@/lib/auth/caller-ip'
import { verifyCaptcha } from '@/lib/auth/captcha'
import { captchaProofSchema } from '@/lib/auth/captcha-proof'
import { isRerunHost } from '@/lib/brand/request-site'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'
import { PHONE_FAILURE_CODES, type PhoneFailure } from '@/lib/phone/failure-messages'
import { isPhoneCountry, toE164 } from '@/lib/phone/normalize'
import { VERIFICATION_CODE_LENGTH, verificationLanguage, type VerificationChannel } from '@/lib/phone/verification'
import type { Database } from '@/app/api/database.types'
import { createClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { readSettledUser } from '@/lib/auth/two-step/gate'

// `reason` is what the client reports to analytics, `error` what it shows.
export type PhoneActionRefusal = ActionFailure & { reason: PhoneFailure; retryAfterSeconds?: number }
export type PhoneActionResult = { ok: true } | PhoneActionRefusal
export type PhoneSendActionResult = { ok: true; channel: VerificationChannel } | PhoneActionRefusal
export type PhoneSignInActionResult = { ok: true; created: boolean; session: SessionTokens } | PhoneActionRefusal

const sendSchema = z.object({
    phone: z.string().trim().min(1).max(32),
    country: z.string().refine(isPhoneCountry),
    channel: z.enum(['sms', 'whatsapp']),
})

const signInSendSchema = sendSchema.extend({ captcha: captchaProofSchema.optional() })

// Where a signed-in account was asked for its number: its account settings, or the prompt that
// follows its first coworker. Carried to Bird, so the delivery reports tell them apart.
const changeSendSchema = sendSchema.extend({ context: z.enum(['settings', 'prompt']).default('settings') })

const signInSchema = sendSchema.extend({ code: z.string().regex(new RegExp(`^\\d{${VERIFICATION_CODE_LENGTH}}$`)) })

const refused = (reason: PhoneFailure, retryAfterSeconds?: number): PhoneActionRefusal => ({
    ...failure(PHONE_FAILURE_CODES[reason]),
    reason,
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
})

const invalidNumber = () => refused('invalid_number')

// The logs keep why a send was turned away, beside what Bird answered.
function sendRefused(result: { error: PhoneFailure; retryAfterSeconds?: number }, { channel, country }: { channel: VerificationChannel; country: string }): PhoneActionRefusal {
    console.warn('[phone] send refused', result.error, channel, country)
    return refused(result.error, result.retryAfterSeconds)
}

const callerLanguage = (requestHeaders: Headers) => verificationLanguage(requestHeaders.get('accept-language'))

function signInPhone(input: { phone: string; country: string }): string | null {
    return isPhoneCountry(input.country) ? toE164(input.phone, input.country) : null
}

export async function sendPhoneSignInCodeAction(input: z.input<typeof signInSendSchema>): Promise<PhoneSendActionResult> {
    const parsed = signInSendSchema.safeParse(input)
    const phone = parsed.success ? signInPhone(parsed.data) : null
    if (!parsed.success || !phone) return invalidNumber()

    if (!(await isRerunHost())) return refused('unavailable')
    const requestHeaders = await headers()
    const ip = callerIp(requestHeaders)
    if (!(await verifyCaptcha(parsed.data.captcha, requestHeaders))) return refused('captcha_failed')

    const result = await startPhoneSignIn(phone, parsed.data.channel, ip, callerLanguage(requestHeaders))
    return result.ok ? result : sendRefused(result, parsed.data)
}

// Signs the visitor into the account this number holds, or creates it.
export async function verifyPhoneSignInCodeAction(input: z.input<typeof signInSchema>): Promise<PhoneSignInActionResult> {
    const parsed = signInSchema.safeParse(input)
    const phone = parsed.success ? signInPhone(parsed.data) : null
    if (!parsed.success || !phone) return refused('wrong_code')
    if (!(await isRerunHost())) return refused('unavailable')

    const result = await completePhoneSignIn(await createClient(), phone, parsed.data.code, parsed.data.channel)
    return result.ok ? result : refused(result.error)
}

// Nobody on an organization's address: an account keeps no number there.
async function signedInAccount(): Promise<PhoneAccount | null> {
    if (!(await isRerunHost())) return null
    const user = await readSettledUser(await createClient())
    return user && !user.is_anonymous ? { id: user.id, email: user.email ?? null } : null
}

const signInFirst = (): PhoneActionRefusal => ({ ...failure('signInToChangeNumber'), reason: 'signed_out' })

// The number a signed-in account adds or moves to, from its account settings or the prompt.
export async function sendPhoneChangeCodeAction(input: z.input<typeof changeSendSchema>): Promise<PhoneSendActionResult> {
    const parsed = changeSendSchema.safeParse(input)
    const phone = parsed.success ? signInPhone(parsed.data) : null
    if (!parsed.success || !phone) return invalidNumber()

    const account = await signedInAccount()
    if (!account) return signInFirst()

    const requestHeaders = await headers()
    const result = await startPhoneChange(account, phone, parsed.data.channel, callerIp(requestHeaders), callerLanguage(requestHeaders), parsed.data.context)
    return result.ok ? result : sendRefused(result, parsed.data)
}

export async function verifyPhoneChangeCodeAction(input: z.input<typeof signInSchema>): Promise<PhoneActionResult> {
    const parsed = signInSchema.safeParse(input)
    const phone = parsed.success ? signInPhone(parsed.data) : null
    if (!parsed.success || !phone) return refused('wrong_code')

    const account = await signedInAccount()
    if (!account) return signInFirst()

    const result = await completePhoneChange(account, phone, parsed.data.code, parsed.data.channel)
    return result.ok ? result : refused(result.error)
}

// The trial's WhatsApp messages go to the member who started it: the prompt asks only them. A member
// list the browser cannot read (each person sees their own row), so the server answers.
export async function isTrialOwnerAction(): Promise<boolean> {
    if (!(await signedInAccount())) return false
    try {
        const ctx = await requireWorkspaceContext()
        return (await earliestMember(ctx.supabase, ctx.workspace.id)) === ctx.userId
    } catch {
        return false
    }
}

// "Later" on the prompt that asks for the number: it does not come back. The row is the account's
// own, created here when it has none yet, and only this column is written.
export async function dismissPhonePromptAction(): Promise<PhoneActionResult> {
    const account = await signedInAccount()
    if (!account) return signInFirst()

    const { error } = await createServiceRoleClient()
        .from('user_phones')
        .upsert<Database['public']['Tables']['user_phones']['Insert']>({ user_id: account.id, prompt_dismissed_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) {
        console.error('[phone] prompt dismissal failed', error.message)
        return refused('unavailable')
    }
    return { ok: true }
}
