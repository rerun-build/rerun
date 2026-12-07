import { messageTimesOf, type TimedMessage } from '@rerun/contracts'
import { useMemo, useState } from 'react'

export function useMessageTimes(messages: readonly TimedMessage[]): string[] {
    const [firstSeen] = useState(() => new Map<string, string>())
    return useMemo(() => messageTimesOf(messages, firstSeen), [messages, firstSeen])
}
