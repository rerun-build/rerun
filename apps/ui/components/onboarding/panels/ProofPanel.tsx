'use client'

import { TESTIMONIALS } from '@rerun/cloud/testimonials'
import { formatNumber } from '@rerun/i18n/format'
import { useLocale, useTranslations } from 'next-intl'
import { ProofQuote } from '../ProofQuote'
import { PanelPage } from './PanelPage'

// Beside the trial: the customers who started the same way, one at a time.
export function ProofPanel({ userCount }: { userCount: number }) {
    const t = useTranslations('onboarding.trial.proof')
    const locale = useLocale()
    if (TESTIMONIALS.length === 0) return null
    // Without a count (the read failed, or fewer than a hundred sign-ups) the quote stays and the titled count goes.
    return (
        <PanelPage title={userCount > 0 ? t('title', { count: formatNumber(userCount, locale) }) : undefined} line={t('line')}>
            <div className="flex h-full flex-col justify-center">
                <div className="mx-auto w-full max-w-xl">
                    <ProofQuote large />
                </div>
            </div>
        </PanelPage>
    )
}
