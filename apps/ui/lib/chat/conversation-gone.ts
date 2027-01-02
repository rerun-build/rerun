import { useEffect, useEffectEvent } from 'react'

const listeners = new Set<(sessionId: string) => void>()

export function announceConversationGone(sessionId: string): void {
    for (const listener of [...listeners]) listener(sessionId)
}

export function onConversationGone(listener: (sessionId: string) => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

/** A conversation archived or deleted anywhere on the page, from the list or from a tab: the chat that holds it closes its tab. */
export function useConversationGone(onGone: (sessionId: string) => void): void {
    const heard = useEffectEvent(onGone)
    useEffect(() => onConversationGone(sessionId => heard(sessionId)), [])
}
