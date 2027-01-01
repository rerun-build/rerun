'use client'

import type { WhiteLabelStripeTier } from '@rerun/contracts'
import { useEffect, useState } from 'react'

import { readFromHub } from '@/lib/reads/read-from-hub'

type SeatPrice = { seats: number | null; tiers: WhiteLabelStripeTier[] | null; settled: boolean }

// The workspaces its plan pays for and the grid of their price, read once a limit offers more of them. Settled once the
// read answered: without the grid, one more is still offered, priced by its quote.
export function useSeatPrice(needed: boolean): SeatPrice {
    const [price, setPrice] = useState<SeatPrice>({ seats: null, tiers: null, settled: false })
    useEffect(() => {
        if (!needed || price.settled) return
        let left = false
        const settle = (read: Omit<SeatPrice, 'settled'>) => !left && setPrice({ ...read, settled: true })
        readFromHub('organizationSeatPrice').then(settle, (err: unknown) => {
            console.error('[organizations] could not read the price of the organization', err)
            settle({ seats: null, tiers: null })
        })
        return () => {
            left = true
        }
    }, [needed, price.settled])
    return price
}
