'use client'

import { useErrorText } from '@/hooks/useErrorText'
import { askInvitedCode, prepareEmailSignIn, resendLiveSignInCode, signInWithPasswordAction } from '@/app/(authflow)/(onboarding)/auth/actions'
import { getPasswordAction, savePasswordAction } from '@/app/api/_actions/password.actions'
import { EmailCodeForm, type EmailCodeStep } from '@/components/auth/EmailCodeForm'
import { useCaptcha } from '@/components/auth/captcha/useCaptcha'
import { EmailSendError, trackEmailSend } from '@/components/auth/email-send'
import { OrganizationSignIn } from '@/components/auth/OrganizationSignIn'
import { asksSecondStep } from '@/lib/auth/two-step/gate'
import { rememberSignInMethod } from '@/lib/auth/last-sign-in'
import { cn } from '@/lib/utils'
import { createClient } from '@/supabase/client'
import { SIGNUP_INTENT_COOKIE } from '@rerun/analytics'
import { setSharedCookie } from '@rerun/analytics/client'
import { useSearchParams } from 'next/navigation'
import type { ReactNode } from 'react'

// One flow for both sign-in and sign-up: the server opens the account first if the address is new,
// then Supabase mails the code. The intent cookie is only set when the server did open it: an
// existing account signing in on a new browser soon after its signup would otherwise be counted
// twice. A code mailed again keeps the cookie the first one set.
export default function EmailAuth({
    beforeEmail,
    onStepChange,
    onSignedIn,
    skipCaptcha = false,
    invitedOnly = false,
    passwordAllowed = false,
}: {
    beforeEmail?: ReactNode
    onStepChange: (step: EmailCodeStep) => void
    onSignedIn: () => void
    skipCaptcha?: boolean
    // On an organization's address the server alone asks for the code, and only for whoever it invited.
    invitedOnly?: boolean
    // On an organization's address that lets its clients sign in with a password too.
    passwordAllowed?: boolean
}) {
    const searchParams = useSearchParams()
    const errorText = useErrorText()
    const supabase = createClient()
    const { containerRef, challenging, getToken } = useCaptcha({ skipped: skipCaptcha || invitedOnly })

    const sendCode = (email: string) =>
        trackEmailSend(async () => {
            if (invitedOnly) {
                const asked = await askInvitedCode(email)
                if (!asked.ok) throw new EmailSendError(errorText(asked), asked.reason)
                return
            }
            const live = await resendLiveSignInCode(email)
            if (live.resent) return live.held ? 'held' : undefined
            const prepared = await prepareEmailSignIn({ email, captcha: await getToken() })
            if (!prepared.ok) throw new EmailSendError(errorText(prepared), prepared.reason)
            if (prepared.created) setSharedCookie(SIGNUP_INTENT_COOKIE, 'email', 1)
            const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } })
            if (error) throw error
        })

    // `settled` is false while the account still owes its second step.
    const proveCode = async (email: string, code: string) => {
        const { data, error } = await supabase.auth.verifyOtp({ email, token: code, type: 'email' })
        if (error) throw error
        rememberSignInMethod('email')
        return { settled: !data.user || !asksSecondStep(data.user) }
    }

    const verifyCode = async (email: string, code: string) => {
        await proveCode(email, code)
        onSignedIn()
    }

    const savePassword = async (password: string) => {
        const saved = await savePasswordAction(password)
        if (!saved.ok) throw new Error(errorText(saved))
    }

    const passwordAvailable = async () => {
        const read = await getPasswordAction()
        return read.ok && read.password !== null
    }

    if (invitedOnly) {
        return (
            <OrganizationSignIn
                passwordAllowed={passwordAllowed}
                defaultEmail={searchParams.get('email') ?? ''}
                beforeEmail={beforeEmail}
                onStepChange={onStepChange}
                sendCode={sendCode}
                verifyCode={proveCode}
                signInWithPassword={signInWithPasswordAction}
                savePassword={savePassword}
                passwordAvailable={passwordAvailable}
                onSignedIn={onSignedIn}
            />
        )
    }

    return (
        <div>
            <EmailCodeForm defaultEmail={searchParams.get('email') ?? ''} sendCode={sendCode} verifyCode={verifyCode} onStepChange={onStepChange} beforeEmail={beforeEmail} />
            <div ref={containerRef} className={cn('flex justify-center', challenging && 'mt-4')} />
        </div>
    )
}
