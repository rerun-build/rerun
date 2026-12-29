import { notOnThisHost, passwordRefused } from '@/app/api/v1/auth/_lib/refusal'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { callerIp } from '@/lib/auth/caller-ip'
import { requestSite } from '@/lib/brand/request-site'
import { normalizeEmail } from '@/lib/email'
import { createSessionlessClient } from '@/supabase/server'
import { signInWithOrganizationPassword } from '@rerun/cloud/organizations.server'
import { mobileApi, type RaisedSession } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

// The app's way in by password on an organization's server that allows it, as the web's: the hub tries
// it, checks the account may still hold it, and hands the session over. A second step, if any, follows
// as after a code.
export const POST = apiRoute(mobileApi.signInWithPassword, { auth: 'public', invalidBody: () => passwordRefused('wrong_password') }, async ({ req, body }): Promise<RaisedSession | Response> => {
    const site = await requestSite()
    if (site.kind !== 'organization') return notOnThisHost()
    if (site.suspended) return passwordRefused('wrong_password')

    const email = normalizeEmail(body.email)
    let session: RaisedSession['session'] | null = null
    const outcome = await signInWithOrganizationPassword({ organizationId: site.organizationId, email, ip: callerIp(req.headers) }, async () => {
        const { data, error } = await createSessionlessClient().auth.signInWithPassword({ email, password: body.password })
        if (error?.status === 429) return 'throttled'
        if (error || !data.session) return null
        session = { accessToken: data.session.access_token, refreshToken: data.session.refresh_token }
        return { user: data.user, accessToken: data.session.access_token }
    })
    if (outcome === 'signed_in' && session) return { session }
    return passwordRefused(outcome === 'too_many' ? 'too_many' : 'wrong_password')
})
