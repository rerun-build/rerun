'use client'

import { TRIAL_DAYS, whiteLabelWorkspaceCents } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useTranslations } from 'next-intl'

import type { AgencyOffer } from '@/ee/lib/organizations/agency-offer'
import { usePriceText } from '@/hooks/usePriceText'

// Beside the showcase the trial is enough; where the showcase is hidden (under `lg`), the price joins it.
export function AgencySubtitle({ offer }: { offer: AgencyOffer }) {
    const { currency } = useCurrency()
    const money = usePriceText()
    const t = useTranslations('auth.page.agency')
    const price = money(whiteLabelWorkspaceCents(offer.workspaces, currency))
    if (!offer.trial) return t('price', { price })
    return (
        <>
            <span className="lg:hidden">{t('trialThenPrice', { days: TRIAL_DAYS, price, zero: money(0) })}</span>
            <span className="max-lg:hidden">{t('trial', { days: TRIAL_DAYS, zero: money(0) })}</span>
        </>
    )
}
