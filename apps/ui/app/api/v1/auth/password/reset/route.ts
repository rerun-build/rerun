import { claimPasswordAttempt } from '@/app/api/_services/email-sign-up.service'
import { notOnThisHost, passwordRefused } from '@/app/api/v1/auth/_lib/refusal'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { callerIp } from '@/lib/auth/caller-ip'
import { passwordWriterOf, type PasswordSave } from '@/lib/auth/organization-password'
import { asksSecondStep } from '@/lib/auth/two-step/gate'
import { requestSite } from '@/lib/brand/request-site'
import { normalizeEmail } from '@/lib/email'
import { createSessionlessClient } from '@/supabase/server'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { setOrganizationPassword } from '@rerun/cloud/organizations.server'
import { mobileApi, type PasswordNotSavedReason, type PasswordReset } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

const NOT_SAVED: Record<Exclude<PasswordSave, 'saved'>, PasswordNotSavedReason> = { unavailable: 'unavailable', invalid: 'unavailable', reauthenticate: 'unavailable', same: 'same_password', weak: 'weak_password' }

// The app's forgotten password on an organization's server: the code proves the address, the password
// is set, then the session is handed over. The code is checked here rather than by the app, which would
// enter on the session before the password is chosen. A password that could not be saved still lets
// the person in, since the code proved the address: the app says why.
export const POST = apiRoute(mobileApi.resetPassword, { auth: 'public' }, async ({ req, body }): Promise<PasswordReset | Response> => {
    const site = await requestSite()
    if (site.kind !== 'organization') return notOnThisHost()
    if (site.suspended) return passwordRefused('unavailable')

    const email = normalizeEmail(body.email)
    if (!(await claimPasswordAttempt(callerIp(req.headers), site.organizationId, email))) return passwordRefused('too_many')
    const supabase = createSessionlessClient()
    const { data, error } = await supabase.auth.verifyOtp({ email, token: body.code, type: 'email' })
    if (error?.status === 429) return passwordRefused('too_many')
    if (error || !data.session || !data.user) return passwordRefused('wrong_code')

    const session = { accessToken: data.session.access_token, refreshToken: data.session.refresh_token }
    if (asksSecondStep(data.user)) return { saved: false, reason: 'two_step', session }
    const saved = await setOrganizationPassword(data.user, site.organizationId, body.password, passwordWriterOf(supabase)).catch(async (failure: unknown) => {
        await createServiceRoleClient().auth.admin.signOut(session.accessToken, 'local')
        throw failure
    })
    return saved === 'saved' ? { saved: true, session } : { saved: false, reason: NOT_SAVED[saved], session }
})
