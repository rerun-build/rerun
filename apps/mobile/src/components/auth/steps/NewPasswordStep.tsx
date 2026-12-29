import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@rerun/contracts'
import { useState } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { resetPassword } from '@/auth/sign-in'
import { AuthField } from '@/components/auth/AuthField'
import { useSignInFlow } from '@/components/auth/SignInFlow'
import { StepTitle } from '@/components/auth/steps/StepTitle'
import { useSignInErrorText } from '@/components/auth/useSignInActions'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'

const NOT_SAVED_KEYS = {
    two_step: 'password.notSaved.two_step',
    same_password: 'password.notSaved.same_password',
    weak_password: 'password.notSaved.weak_password',
    unavailable: 'password.notSaved.unavailable',
} as const

// After the code of a forgotten password: the hub checks the code with the new password, then the session
// opens and the root layout swaps the sign-in screens for the app on its own. A password the hub could not
// save is said in an alert, which stays up across that swap.
export function NewPasswordStep({ code }: { code: string }) {
    const { email, setThinking } = useSignInFlow()
    const t = useTranslations('mobileAuth')
    const errorText = useSignInErrorText()
    const [password, setPassword] = useState('')
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)

    const save = async () => {
        if (password.length < PASSWORD_MIN_LENGTH) return setError(t('password.tooShort', { min: PASSWORD_MIN_LENGTH }))
        if (password.length > PASSWORD_MAX_LENGTH) return setError(t('password.tooLong', { max: PASSWORD_MAX_LENGTH }))
        setSaving(true)
        setThinking(true)
        setError(null)
        try {
            const { notSaved } = await resetPassword(email.trim(), code, password)
            if (notSaved) Alert.alert(t('password.notSaved.title'), t(Object.hasOwn(NOT_SAVED_KEYS, notSaved) ? NOT_SAVED_KEYS[notSaved as keyof typeof NOT_SAVED_KEYS] : NOT_SAVED_KEYS.unavailable))
        } catch (failure) {
            setError(errorText(failure))
            setSaving(false)
            setThinking(false)
        }
    }

    return (
        <>
            <StepTitle title={t('password.newTitle')} subtitle={email.trim()} />
            <AuthField
                kind="new-password"
                label={t('password.new')}
                value={password}
                onChangeText={text => {
                    setPassword(text)
                    setError(null)
                }}
                placeholder={t('password.new')}
                invalid={!!error}
                autoFocus
                returnKeyType="go"
                onSubmit={save}
            />
            {error && (
                <AppText variant="footnote" tone="destructive">
                    {error}
                </AppText>
            )}
            <Button label={t('password.save')} size="lg" loading={saving} disabled={!password} onPress={save} />
        </>
    )
}
