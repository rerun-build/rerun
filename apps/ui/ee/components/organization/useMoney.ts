import { formatAmount, PLAN_CURRENCY } from '@rerun/contracts'
import { useLocale } from 'next-intl'

export function useMoney() {
    const locale = useLocale()
    return (cents: number) => formatAmount(cents, PLAN_CURRENCY, locale)
}
