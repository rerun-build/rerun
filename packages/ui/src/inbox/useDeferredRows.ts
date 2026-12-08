'use client'

import { startTransition, useEffect, useState } from 'react'

// More than the tallest list shows: the rest of the rows mount once the card is on screen.
const FIRST_SCREEN_ROWS = 12
// Past the row's drop and the pill's spring, the two ways the card opens.
const REST_OF_ROWS_DELAY_MS = 300

/**
 * How many rows the list may mount. Mounting every row of a long inbox at once froze the card's opening:
 * the first screen comes with the card, the rest in one go once it has finished opening, so they never
 * cut into its animation.
 */
export function useDeferredRows(startWithAllRows: boolean, revealAll: boolean): number {
    const [allRows, setAllRows] = useState(startWithAllRows)
    if (revealAll && !allRows) setAllRows(true)

    useEffect(() => {
        if (allRows) return
        const timer = setTimeout(() => startTransition(() => setAllRows(true)), REST_OF_ROWS_DELAY_MS)
        return () => clearTimeout(timer)
    }, [allRows])

    return allRows ? Infinity : FIRST_SCREEN_ROWS
}
