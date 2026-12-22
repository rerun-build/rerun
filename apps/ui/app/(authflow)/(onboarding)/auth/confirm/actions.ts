'use server'

import { LAST_SIGN_IN_COOKIE, LAST_SIGN_IN_MAX_AGE_SECONDS } from '@/lib/auth/last-sign-in-cookie'
import { internalPath } from '@/lib/auth/internal-path'
import { PENDING_INVITE_COOKIE } from '@/lib/auth/pending-invite'
import { invitationAwaitingSignIn } from '@/lib/auth/pending-invite.server'
import { TEAM_SESSION_COOKIE, TEAM_SESSION_MAX_AGE_SECONDS, TEAM_SIGN_IN_PARAM, TEAM_SIGN_IN_VALUE } from '@/lib/auth/team-session'
import { routes } from '@/lib/routes'
import { createClient } from '@/supabase/server'
import { captureServer } from '@rerun/analytics/server'
import { type EmailOtpType, type User } from '@supabase/supabase-js'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'

// Consumes the emailed sign-in token (verifyOtp) and sets the session cookies. Fired by an explicit
// POST (the click), so the browser's prefetch of the link never spends the token.
export async function confirmLogin(formData: FormData) {
    const tokenHash = formData.get('token_hash')?.toString()
    const type = formData.get('type')?.toString() as EmailOtpType | undefined
    const cookieStore = await cookies()

    let ok = false
    let account: User | null = null
    if (tokenHash && type) {
        const supabase = await createClient()
        const { data, error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash })
        ok = !error
        account = data.user
        const email = data.user?.email
        if (ok && email) {
            const sentAt = cookieStore.get('rr_verif_sent_at')?.value
            const delay_seconds = sentAt ? Math.round((Date.now() - Number(sentAt)) / 1000) : undefined
            await captureServer(email, 'email_verification_completed', { via: 'link', delay_seconds })
        }
    }
    if (!ok) redirect(routes.authCodeError)
    cookieStore.set(LAST_SIGN_IN_COOKIE, 'email', { path: '/', maxAge: LAST_SIGN_IN_MAX_AGE_SECONDS, sameSite: 'lax' })
    if (account && formData.get(TEAM_SIGN_IN_PARAM) === TEAM_SIGN_IN_VALUE) {
        cookieStore.set(TEAM_SESSION_COOKIE, account.id, { path: '/', maxAge: TEAM_SESSION_MAX_AGE_SECONDS, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', httpOnly: true })
    } else {
        cookieStore.delete(TEAM_SESSION_COOKIE)
    }

    const pendingInvite = cookieStore.get(PENDING_INVITE_COOKIE)?.value
    if (pendingInvite) cookieStore.delete(PENDING_INVITE_COOKIE)
    redirect(internalPath(pendingInvite ?? (account ? await invitationAwaitingSignIn(account) : undefined), routes.home))
}
