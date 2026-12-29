import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AuthField } from '@/components/auth/AuthField'
import { useSignInFlow } from '@/components/auth/SignInFlow'
import { StepTitle } from '@/components/auth/steps/StepTitle'
import { TextLink } from '@/components/auth/TextLink'
import { useEmailCode, usePasswordOffered } from '@/components/auth/useSignInActions'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { spacing } from '@/theme/tokens'

export function EmailStep() {
    const { email, setEmail, goTo } = useSignInFlow()
    const { send, sending, error, clearError } = useEmailCode()
    const passwordOffered = usePasswordOffered()
    const t = useTranslations('mobileAuth')

    return (
        <>
            <StepTitle title={t('email.title')} />
            <AuthField
                kind="email"
                label={t('email.label')}
                value={email}
                onChangeText={text => {
                    setEmail(text)
                    clearError()
                }}
                onSubmit={send}
                placeholder={t('email.placeholder')}
                invalid={!!error}
                autoFocus
                returnKeyType="send"
            />
            {error && (
                <AppText variant="footnote" tone="destructive">
                    {error}
                </AppText>
            )}
            <Button label={t('email.send')} size="lg" loading={sending} disabled={!email.trim()} onPress={send} />
            {passwordOffered && (
                <View style={{ alignItems: 'center', marginTop: spacing.xs }}>
                    <TextLink label={t('password.use')} onPress={() => goTo({ name: 'password' })} />
                </View>
            )}
        </>
    )
}
