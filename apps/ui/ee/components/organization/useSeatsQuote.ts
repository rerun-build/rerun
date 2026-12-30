import { useEffect, useRef, useState } from 'react'

import type { SeatsQuote } from '@/ee/services/organization-seats.service'

import type { ConsoleResult } from './types'

const QUOTE_DELAY_MS = 300

export type QuoteSeats = (seats: number) => Promise<ConsoleResult<{ quote: SeatsQuote }>>

// `current`: the count nothing is quoted for, null when every count is (ending a trial).
export function useSeatsQuote(target: number, current: number | null, onQuote: QuoteSeats): { quote: SeatsQuote | null; failed: boolean } {
    const [state, setState] = useState<{ target: number | null; quote: SeatsQuote | null; failed: boolean }>({ target: current, quote: null, failed: false })
    const latest = useRef(onQuote)
    useEffect(() => {
        latest.current = onQuote
    })
    useEffect(() => {
        if (target === current) return
        let left = false
        const timer = setTimeout(async () => {
            const result = await latest.current(target).catch(() => null)
            if (!left) setState({ target, quote: result?.ok ? result.quote : null, failed: !result?.ok })
        }, QUOTE_DELAY_MS)
        return () => {
            left = true
            clearTimeout(timer)
        }
    }, [target, current])
    return state.target === target ? { quote: state.quote, failed: state.failed } : { quote: null, failed: false }
}
