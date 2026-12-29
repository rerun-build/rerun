import { looksLikeEmail } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { View, type TextInputInstance } from 'react-native'
import { useTranslations } from 'use-intl'

import { signInWithPassword } from '@/auth/sign-in'
import { AuthField } from '@/components/auth/AuthField'
import { useSignInFlow } from '@/components/auth/SignInFlow'
import { StepTitle } from '@/components/auth/steps/StepTitle'
import { TextLink } from '@/components/auth/TextLink'
import { useEmailCode, useSignInErrorText } from '@/components/auth/useSignInActions'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { spacing } from '@/theme/tokens'

// Offered by an organization's server that allows it. Once the session opens, the root layout swaps the
// sign-in screens for the app on its own.
export function PasswordStep() {
    const { email, setEmail, setThinking } = useSignInFlow()
    const t = useTranslations('mobileAuth')
    const errorText = useSignInErrorText()
    const forgot = useEmailCode({ forgotPassword: true })
    const byCode = useEmailCode()
    const passwordField = useRef<TextInputInstance>(null)
    const [password, setPassword] = useState('')
    const [signingIn, setSigningIn] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const shownError = error ?? forgot.error ?? byCode.error

    const clearErrors = () => {
        setError(null)
        forgot.clearError()
        byCode.clearError()
    }

    const signIn = async () => {
        if (!looksLikeEmail(email)) return setError(t('errors.email.invalid_email'))
        if (!password) return passwordField.current?.focus()
        setSigningIn(true)
        setThinking(true)
        clearErrors()
        try {
            await signInWithPassword(email.trim(), password)
        } catch (failure) {
            setError(errorText(failure))
            setPassword('')
            setSigningIn(false)
            setThinking(false)
        }
    }

    const busy = signingIn || forgot.sending || byCode.sending

    // A refused password must not hide why the code did not go.
    const sendCode = (way: typeof forgot) => {
        clearErrors()
        void way.send()
    }

    return (
        <>
            <StepTitle title={t('password.use')} />
            <AuthField
                kind="email"
                label={t('email.label')}
                value={email}
                onChangeText={text => {
                    setEmail(text)
                    clearErrors()
                }}
                placeholder={t('email.placeholder')}
                returnKeyType="next"
                onSubmit={() => passwordField.current?.focus()}
            />
            <AuthField
                ref={passwordField}
                kind="password"
                label={t('password.label')}
                value={password}
                onChangeText={text => {
                    setPassword(text)
                    clearErrors()
                }}
                placeholder={t('password.label')}
                invalid={!!error}
                autoFocus={!!email.trim()}
                returnKeyType="go"
                onSubmit={signIn}
            />
            {shownError && (
                <AppText variant="footnote" tone="destructive">
                    {shownError}
                </AppText>
            )}
            <Button label={t('password.signIn')} size="lg" loading={signingIn} disabled={!email.trim() || !password || busy} onPress={signIn} />
            <View style={{ alignItems: 'center', gap: spacing.lg, marginTop: spacing.xs }}>
                <TextLink label={t('password.forgot')} disabled={busy} onPress={() => sendCode(forgot)} />
                <TextLink label={t('password.useCode')} disabled={busy} onPress={() => sendCode(byCode)} />
            </View>
        </>
    )
}
