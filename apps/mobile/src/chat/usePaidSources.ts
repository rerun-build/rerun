import { paidDataSourcesByTurn, type PaidTurnSources } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useMemo } from 'react'

import { useCreditsOpen } from '@/data/useCreditsOpen'

const NONE: Map<string, PaidTurnSources> = new Map()

// What each turn spent on paid data, for its pill: nothing once the organization closed the credits.
export function usePaidSources(messages: UIMessage[]): Map<string, PaidTurnSources> {
    const credits = useCreditsOpen()
    return useMemo(() => (credits ? paidDataSourcesByTurn(messages) : NONE), [messages, credits])
}
