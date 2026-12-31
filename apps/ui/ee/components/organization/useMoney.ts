import { formatAmount } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useLocale } from 'next-intl'

export function useMoney() {
    const locale = useLocale()
    const { currency } = useCurrency()
    return (cents: number) => formatAmount(cents, currency, locale)
}
