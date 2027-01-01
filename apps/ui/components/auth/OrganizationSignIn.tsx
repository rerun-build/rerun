'use client'

import { AuthDivider } from '@/components/auth/AuthMethods'
import { EmailCodeForm, type EmailCodeStep, type EmailSendOutcome } from '@/components/auth/EmailCodeForm'
import { NewPasswordForm } from '@/components/auth/NewPasswordForm'
import { PasswordSignInForm, type PasswordSignInError } from '@/components/auth/PasswordSignInForm'
import { Button } from '@/components/ui/button'
import { KeyIcon, MailIcon } from '@/lib/icons'
import { errorMessage } from '@rerun/contracts'
import { StepTransition } from '@rerun/ui/steps'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

type OrganizationSignInStep = { kind: 'code' } | { kind: 'password' } | { kind: 'reset'; email: string } | { kind: 'new-password' }

const ORDER: Record<OrganizationSignInStep['kind'], number> = { code: 0, password: 1, reset: 2, 'new-password': 3 }

// The sign-in of an organization's address: the email code, as on every address, and under it the
// password when the organization allows one.
export function OrganizationSignIn({
    passwordAllowed,
    sendCode,
    verifyCode,
    signInWithPassword,
    savePassword,
    passwordAvailable,
    onSignedIn,
    defaultEmail,
    beforeEmail,
    onStepChange,
}: {
    passwordAllowed: boolean
    sendCode: (email: string) => Promise<EmailSendOutcome>
    // `settled` is false while the account still owes its second step.
    verifyCode: (email: string, code: string) => Promise<{ settled: boolean }>
    signInWithPassword?: (email: string, password: string) => Promise<PasswordSignInError | null>
    // A reset ends signed in, on the password chosen after its code. An account with a second step goes
    // through it first and lands in the app: it sets its password from Security.
    savePassword: (password: string) => Promise<void>
    // Once the code is proven: whether this account may hold a password here. One that may not is let in.
    passwordAvailable: () => Promise<boolean>
    onSignedIn: () => void
    defaultEmail?: string
    beforeEmail?: ReactNode
    onStepChange?: (step: EmailCodeStep) => void
}) {
    const t = useTranslations('auth.password')
    const tMethods = useTranslations('auth.methods')
    const [step, setStepState] = useState<OrganizationSignInStep>({ kind: 'code' })
    const [direction, setDirection] = useState(1)
    const [codeOnEmailStep, setCodeOnEmailStep] = useState(true)

    const go = (next: OrganizationSignInStep) => {
        setDirection(ORDER[next.kind] >= ORDER[step.kind] ? 1 : -1)
        setStepState(next)
    }

    const verifyAndEnter = async (email: string, code: string) => {
        await verifyCode(email, code)
        onSignedIn()
    }

    // The code proved the address: whoever cannot choose a password now still gets in, and is told.
    const verifyAndReset = async (email: string, code: string) => {
        const { settled } = await verifyCode(email, code)
        if (!settled) {
            toast.info(t('setFromSecurity'))
            return onSignedIn()
        }
        if (await passwordAvailable()) return go({ kind: 'new-password' })
        toast.info(t('notAvailable'))
        onSignedIn()
    }

    const saveAndEnter = async (password: string) => {
        await savePassword(password)
        onSignedIn()
    }

    const forgot = async (email: string) => {
        if (!email) return go({ kind: 'reset', email: '' })
        try {
            await sendCode(email)
            go({ kind: 'reset', email })
        } catch (error) {
            toast.error(errorMessage(error))
        }
    }

    return (
        <StepTransition stepKey={step.kind} direction={direction}>
            {step.kind === 'code' && (
                <div className="space-y-4">
                    <EmailCodeForm
                        defaultEmail={defaultEmail}
                        beforeEmail={beforeEmail}
                        sendCode={sendCode}
                        verifyCode={verifyAndEnter}
                        onStepChange={next => {
                            setCodeOnEmailStep(next === 'email')
                            onStepChange?.(next)
                        }}
                    />
                    {passwordAllowed && codeOnEmailStep && (
                        <>
                            <AuthDivider>{tMethods('or')}</AuthDivider>
                            <Button type="button" variant="outline" className="w-full gap-2" onClick={() => go({ kind: 'password' })}>
                                <KeyIcon className="size-4" />
                                {t('usePassword')}
                            </Button>
                        </>
                    )}
                </div>
            )}
            {step.kind === 'password' && (
                <div className="space-y-4">
                    <PasswordSignInForm onForgotPassword={email => void forgot(email)} signIn={signInWithPassword} onSignedIn={onSignedIn} />
                    <AuthDivider>{tMethods('or')}</AuthDivider>
                    <Button type="button" variant="outline" className="w-full gap-2" onClick={() => go({ kind: 'code' })}>
                        <MailIcon className="size-4" />
                        {t('useCode')}
                    </Button>
                </div>
            )}
            {step.kind === 'reset' && <EmailCodeForm purpose="change" initialSentTo={step.email || undefined} sendCode={sendCode} verifyCode={verifyAndReset} />}
            {step.kind === 'new-password' && (
                <div className="space-y-4">
                    <p className="text-sm font-medium">{t('newTitle')}</p>
                    <NewPasswordForm submitLabel={t('saveAndEnter')} onSave={saveAndEnter} />
                </div>
            )}
        </StepTransition>
    )
}
