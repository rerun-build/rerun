import { useEffect, useEffectEvent } from 'react'

const listeners = new Set<(sessionId: string) => void>()

export function announceConversationGone(sessionId: string): void {
    for (const listener of [...listeners]) listener(sessionId)
}

/** A conversation archived or deleted anywhere on the page, from the list or from a tab: the chat that holds it closes its tab. */
export function useConversationGone(onGone: (sessionId: string) => void): void {
    const heard = useEffectEvent(onGone)
    useEffect(() => {
        const listener = (sessionId: string) => heard(sessionId)
        listeners.add(listener)
        return () => void listeners.delete(listener)
    }, [])
}
