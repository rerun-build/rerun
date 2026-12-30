import { useEffect } from 'react'
import { prefixedAttribution, SIGNUP_INTENT_COOKIE, type SignupMethod } from '@rerun/analytics'
import { deleteSharedCookie, getCookie, readAttribution, setSharedCookie, track } from '@rerun/analytics/client'
import { reportAffiliateSignup } from '@rerun/contracts'
import { adEventId, reportAdConversion } from '@rerun/contracts/browser'

const SIGNUP_REPORTED_COOKIE = 'rr_signup_at'
const FRESH_SIGNUP_MS = 60 * 60 * 1000

export function isFreshSignup(signedUpAt: string | null): boolean {
    return signedUpAt !== null && Date.now() - Date.parse(signedUpAt) <= FRESH_SIGNUP_MS
}

type NewAccount = { userId: string | null; email: string | null; signedUpAt: string | null; contentName?: 'white_label' }

// The intent cookie says an account is about to be born: every sign-in path that can land on an
// account already signed up leaves it out, or has it cleared (`/auth/callback` for Google). It is
// reported once `signedUpAt` is known, the server stamping it the moment the account is provisioned.
// The freshness window only guards against a forgotten cookie.
//
// Every page an account can be born on calls it: the shell through `SessionProvider`, and the white
// label's sign-up page, which has none.
export function useReportAccountCreated({ userId, email, signedUpAt, contentName }: NewAccount): void {
    useEffect(() => {
        if (!userId || !signedUpAt) return
        if (getCookie(SIGNUP_REPORTED_COOKIE)) return
        const method = getCookie(SIGNUP_INTENT_COOKIE) as SignupMethod | undefined
        if (!method) return
        if (!isFreshSignup(signedUpAt)) {
            deleteSharedCookie(SIGNUP_INTENT_COOKIE)
            return
        }
        // The first touch is frozen on the person and rides every event as `ft_*`, the last one follows the latest campaign it came on.
        const { first, last } = readAttribution()
        track('account_created', { method, ...prefixedAttribution('last_', last) }, { setOnce: prefixedAttribution('initial_', first), set: prefixedAttribution('last_', last) })
        // The only moment an affiliate can be credited: the referral cookie is still there, and
        // this effect is the one place that knows the account is new rather than merely signed in.
        reportAffiliateSignup({ email: email ?? undefined, externalUserId: userId })
        reportAdConversion({ event: 'CompleteRegistration', eventId: adEventId.registration(userId), contentName })
        setSharedCookie(SIGNUP_REPORTED_COOKIE, String(Date.now()))
        deleteSharedCookie(SIGNUP_INTENT_COOKIE)
    }, [userId, email, signedUpAt, contentName])
}
