'use client'

import { useTranslations } from 'next-intl'

import type { SignInWindowProps } from './types'

export function SignInWords({ service, outcome }: Pick<SignInWindowProps, 'service' | 'outcome'>) {
    const t = useTranslations('services.signInPopup')
    const title = service
        ? {
              waiting: t('title', { name: service.name }),
              connected: t('connectedTitle', { name: service.name }),
              failed: t('failedTitle', { name: service.name }),
          }[outcome.state]
        : { waiting: t('opening'), connected: t('connectedUnnamed'), failed: t('failedUnnamed') }[outcome.state]
    const detail = outcome.state === 'connected' ? outcome.account : outcome.state === 'failed' ? outcome.reason : null

    return (
        <div className="flex flex-col items-center gap-2 text-center">
            <h1 className="max-w-full text-xl leading-7 font-semibold text-balance break-words">{title}</h1>
            {detail && <p className="max-w-full text-sm text-pretty break-words text-muted-foreground">{detail}</p>}
        </div>
    )
}
