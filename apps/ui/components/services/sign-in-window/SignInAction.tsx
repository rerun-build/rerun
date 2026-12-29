'use client'

import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'

import type { SignInWindowProps } from './types'

export function SignInAction({ outcome, onClose }: Pick<SignInWindowProps, 'outcome' | 'onClose'>) {
    const t = useTranslations('services.signInPopup')
    const waiting = outcome.state === 'waiting'
    return (
        <Button size="lg" className="h-11 w-full" disabled={waiting} onClick={onClose}>
            {waiting && <Spinner />}
            {waiting ? t('opening') : t('close')}
        </Button>
    )
}
