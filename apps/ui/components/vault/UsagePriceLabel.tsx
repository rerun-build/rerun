'use client'

import { useTranslations } from 'next-intl'
import { creditsFromMicros } from '@rerun/contracts'
import type { VaultUsagePrice } from '@/lib/vault/types'

const creditsOf = (price: VaultUsagePrice) => Math.max(1, creditsFromMicros(price.billedMicros))

// What one unit of a pay-as-you-go app costs on the Rerun credit: "2 credits per post".
export function UsagePriceLabel({ price }: { price: VaultUsagePrice }) {
    const t = useTranslations('vault')
    return <>{t(`usagePrice.${price.operation}`, { count: creditsOf(price) })}</>
}

