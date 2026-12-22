'use client'

import type { Brand } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { EmailCodeForm } from '@/components/auth/EmailCodeForm'
import { OnboardingHeading, OnboardingPage, OnboardingStepLayout } from '@/components/onboarding/OnboardingPage'

const settle = async () => {}

// The sign-in page as the organization's clients meet it: its logo, the form, and the half it chose.
export function AuthPreview({ brand }: { brand: Brand }) {
    const t = useTranslations('auth.page.invited')
    const tPreview = useTranslations('organization.preview')
    return (
        <OnboardingPage stepKey="signin" brandPanel>
            <OnboardingStepLayout heading={<OnboardingHeading title={tPreview('signIn', { name: brand.name })} subtitle={t('subtitle')} />}>
                <EmailCodeForm sendCode={settle} verifyCode={settle} />
            </OnboardingStepLayout>
        </OnboardingPage>
    )
}
