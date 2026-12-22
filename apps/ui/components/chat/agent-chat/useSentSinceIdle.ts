'use client'

import { useState } from 'react'

/**
 * Whether this tab sent a turn since the conversation last read as idle. An idle read before that turn
 * cannot have closed the card it stops on: after a Send now left the session idle on the board, a tab
 * whose Realtime went quiet never heard it move again, and the card stayed hidden (RER-1598).
 */
export function useSentSinceIdle(sessionIdle: boolean, status: string): boolean {
    const [seen, setSeen] = useState({ sessionIdle, status, sent: status === 'submitted' })
    if (seen.sessionIdle === sessionIdle && seen.status === status) return seen.sent
    let sent = seen.sent
    if (sessionIdle && !seen.sessionIdle) sent = false
    if (status === 'submitted' && seen.status !== 'submitted') sent = true
    setSeen({ sessionIdle, status, sent })
    return sent
}
