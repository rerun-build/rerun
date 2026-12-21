import { creditsFromMicros, type VaultUsagePriceView } from '@rerun/contracts'
import { useTranslations } from 'use-intl'

// "2 credits per post": what one unit of an app paid per call (X) takes off the Rerun credit. Null for a
// unit this build has no words for.
export function useUsagePriceText(): (price: VaultUsagePriceView | null | undefined) => string | null {
    const t = useTranslations('mobileConnectors.usagePrice')
    return price => (price?.operation === 'post' ? t('post', { count: Math.max(1, creditsFromMicros(price.billedMicros)) }) : null)
}
