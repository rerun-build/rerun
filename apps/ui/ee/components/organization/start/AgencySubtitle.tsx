'use client'

import { TRIAL_DAYS, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { useTranslations } from 'next-intl'

import { usd } from '@/ee/components/dialogs/billing/parts'
import type { AgencyOffer } from '@/ee/lib/organizations/agency-offer'

// Beside the showcase the trial is enough; where the showcase is hidden (under `lg`), the price joins it.
export function AgencySubtitle({ offer }: { offer: AgencyOffer }) {
    const t = useTranslations('auth.page.agency')
    const price = usd(whiteLabelWorkspaceCents(offer.workspaces))
    if (!offer.trial) return t('price', { price })
    return (
        <>
            <span className="lg:hidden">{t('trialThenPrice', { days: TRIAL_DAYS, price })}</span>
            <span className="max-lg:hidden">{t('trial', { days: TRIAL_DAYS })}</span>
        </>
    )
}
