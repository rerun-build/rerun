'use client'

import { startedMeetingOf, type StartedMeeting } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { useCallback, useSyncExternalStore } from 'react'

// The call a conversation last sent its coworker into: while it goes on, its card sits on the composer
// instead of scrolling away with the replies the call wakes.
export function latestStartedMeeting(messages: readonly UIMessage[]): StartedMeeting | null {
    for (let m = messages.length - 1; m >= 0; m--) {
        const parts = messages[m].parts
        for (let p = parts.length - 1; p >= 0; p--) {
            const part = parts[p]
            if (!part.type.startsWith('tool-') && part.type !== 'dynamic-tool') continue
            const started = startedMeetingOf(part)
            if (started) return started
        }
    }
    return null
}

// The calls a card on a composer shows right now: their card in the transcript steps aside.
const docked = new Set<string>()
const listeners = new Set<() => void>()

export function setMeetingDocked(meetingId: string, live: boolean): void {
    if (docked.has(meetingId) === live) return
    if (live) docked.add(meetingId)
    else docked.delete(meetingId)
    for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener)
    return () => listeners.delete(listener)
}

export function useMeetingDocked(meetingId: string): boolean {
    const read = useCallback(() => docked.has(meetingId), [meetingId])
    return useSyncExternalStore(subscribe, read, () => false)
}
