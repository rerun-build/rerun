'use client'

import { addonPriceCents, coworkersUsing } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useLocale, useTranslations } from 'next-intl'
import { usePriceText } from '@/hooks/usePriceText'
import { COWORKER_IS_ACCOUNT, type AddonAccount, type AddonCost, type AddonView } from './addon'

export function useAddonText() {
    const t = useTranslations('addons')
    const locale = useLocale()
    const money = usePriceText()
    const { currency } = useCurrency()

    const coworkers = (addon: AddonView) => {
        const count = coworkersUsing(addon)
        return addon.everyCoworker && count > 0 && count === addon.coworkers.length ? t('summary.everyCoworker') : t('summary.coworkers', { count })
    }

    const lead = (addon: AddonView) => {
        if (addon.base) return addon.base
        if (COWORKER_IS_ACCOUNT.includes(addon.slug)) return null
        return t(addon.slug === 'whatsapp' ? 'summary.numbers' : 'summary.accounts', { count: addon.accounts.length })
    }

    return {
        t,
        locale,
        name: (addon: AddonView) => t(`name.${addon.slug}`),
        accountName: (addon: AddonView, account: AddonAccount) => account.name ?? t(`name.${addon.slug}`),
        signedOut: (addon: AddonView) => addon.accounts.filter(account => account.status === 'signedOut').length,
        // "1 account · 3 coworkers"
        summary: (addon: AddonView) => {
            if (!addon.connected) return t(`pitch.${addon.slug}`)
            const what = lead(addon)
            if (addon.machine && what) return what
            return what ? t('summary.both', { what, who: coworkers(addon) }) : coworkers(addon)
        },
        cost: (cost: AddonCost | null) => {
            if (!cost) return null
            if (cost.kind !== 'monthly') return t(`cost.${cost.kind}`)
            return t(`cost.monthly.${cost.unit}`, { price: money(addonPriceCents(cost.slot, 'monthly', currency)) })
        },
    }
}
