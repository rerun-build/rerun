'use server'

import { claimEmailCodeAsk, ensureEmailAccount } from '@/app/api/_services/email-sign-up.service'
import { resendSignInCodeIfLive } from '@/app/api/_services/sign-in-code.service'
import { callerIp } from '@/lib/auth/caller-ip'
import { EMAIL_PREPARATION_CODES, type EmailPreparationFailure } from '@/lib/auth/email-sign-in-messages'
import { failure, type ActionFailure } from '@/lib/i18n/action-error'
import { isRerunHost, requestSite } from '@/lib/brand/request-site'
import { verifyCaptcha } from '@/lib/auth/captcha'
import { captchaProofSchema, type CaptchaProof } from '@/lib/auth/captcha-proof'
import { normalizeEmail } from '@/lib/email'
import { createClient } from '@/supabase/server'
import { askInvitedSignInCode, signInWithOrganizationPassword } from '@rerun/cloud/organizations.server'
import { PASSWORD_MAX_LENGTH, reportBestEffortFailure } from '@rerun/contracts'
import type { PasswordSignInError } from '@/components/auth/PasswordSignInForm'
import { DEFAULT_LOCALE, isStableLocale } from '@rerun/i18n'
import { getLocale } from 'next-intl/server'
import { headers } from 'next/headers'
import { z } from 'zod'

// Asked before every new code: Supabase voids the previous code each time it mints one, so while
// the last one is still good it is mailed again instead. `resent: false` means ask Supabase, `held`
// that the last one left less than a minute ago and nothing new was mailed.
export async function resendLiveSignInCode(email: string): Promise<{ resent: boolean; held: boolean }> {
    if (!(await isRerunHost())) return { resent: false, held: false }
    const supabase = await createClient()
    const { data } = await supabase.auth.getUser()
    const outcome = await resendSignInCodeIfLive(normalizeEmail(email), data.user?.id ?? null)
    return { resent: outcome !== null, held: outcome === 'held' }
}

const prepareSchema = z.object({ email: z.string().trim().email().max(320), captcha: captchaProofSchema.optional() })

export type EmailSignInPreparation = { ok: true; created: boolean } | (ActionFailure & { reason: EmailPreparationFailure })

const preparationRefused = (reason: EmailPreparationFailure) => ({ ...failure(EMAIL_PREPARATION_CODES[reason]), reason })

// What every ask for a code goes through before Supabase hears of it: the robot check, then the pace
// of the network behind the caller. `null` when the caller may go on.
async function refuseCodeAsk(captcha: CaptchaProof | undefined): Promise<{ ip: string; refusal: EmailPreparationFailure | null }> {
    const requestHeaders = await headers()
    const ip = callerIp(requestHeaders)
    if (!(await verifyCaptcha(captcha, requestHeaders))) return { ip, refusal: 'captcha_failed' }
    if (!(await claimEmailCodeAsk(ip))) return { ip, refusal: 'too_many_codes' }
    return { ip, refusal: null }
}

// Called before Supabase is asked for a new code, which it then mails to an account that exists.
export async function prepareEmailSignIn(input: z.input<typeof prepareSchema>): Promise<EmailSignInPreparation> {
    const parsed = prepareSchema.safeParse(input)
    if (!parsed.success) return preparationRefused('invalid_email')
    if (!(await isRerunHost())) return preparationRefused('unavailable')

    const { ip, refusal } = await refuseCodeAsk(parsed.data.captcha)
    if (refusal) return preparationRefused(refusal)

    const result = await ensureEmailAccount(normalizeEmail(parsed.data.email), ip)
    return result.ok ? result : preparationRefused(result.error)
}

// The only way in on an organization's address. Whoever the address belongs to, the answer is the
// same: a code is on its way if somebody here invited them.
export async function askInvitedCode(rawEmail: string): Promise<{ ok: true } | (ActionFailure & { reason: EmailPreparationFailure })> {
    const site = await requestSite()
    if (site.kind !== 'organization' || site.suspended) return preparationRefused('unavailable')
    const parsed = prepareSchema.shape.email.safeParse(rawEmail)
    if (!parsed.success) return preparationRefused('invalid_email')

    const spoken = await getLocale()
    const locale = isStableLocale(spoken) ? spoken : DEFAULT_LOCALE
    const outcome = await askInvitedSignInCode({ organizationId: site.organizationId, brand: site.brand, email: normalizeEmail(parsed.data), ip: callerIp(await headers()), locale })
    return outcome === 'asked' ? { ok: true } : preparationRefused('too_many_codes')
}

// The way in by password on an organization's address that allows it. Every refusal reads the same,
// so the answer tells nothing of the address; the hub counts the tries itself, as Supabase sees them all
// come from here.
export async function signInWithPasswordAction(rawEmail: string, password: string): Promise<PasswordSignInError | null> {
    const site = await requestSite()
    if (site.kind !== 'organization' || site.suspended) return 'wrong'
    const parsed = prepareSchema.shape.email.safeParse(rawEmail)
    if (!parsed.success || !password || password.length > PASSWORD_MAX_LENGTH) return 'wrong'

    const email = normalizeEmail(parsed.data)
    const supabase = await createClient()
    let opened = false
    const outcome = await signInWithOrganizationPassword({ organizationId: site.organizationId, email, ip: callerIp(await headers()) }, async () => {
        const { data, error } = await supabase.auth.signInWithPassword({ email, password })
        if (error?.status === 429) return 'throttled'
        if (error || !data.session) return null
        opened = true
        return { user: data.user, accessToken: data.session.access_token }
    })
    if (outcome === 'signed_in') return null
    // Closed by the hub already: this takes its cookies away.
    if (opened) await supabase.auth.signOut({ scope: 'local' }).catch(error => reportBestEffortFailure(error, 'auth.password.clearRefusedSession'))
    return outcome === 'too_many' ? 'tooManyAttempts' : 'wrong'
}
