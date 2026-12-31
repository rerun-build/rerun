import { formatAmount } from '@rerun/contracts'
import { useCurrency } from '@rerun/ui/forms'
import { useCallback } from 'react'

/** Writes an amount in the currency of the prices around it, as `UsdFlow` animates it. */
export function usePriceText(): (cents: number) => string {
    const { currency } = useCurrency()
    return useCallback((cents: number) => formatAmount(cents, currency), [currency])
}
