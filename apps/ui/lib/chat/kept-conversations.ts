'use client'

import { engineMessageIdOf, lastTurns, MESSAGE_PAGE_TURNS, messageText } from '@rerun/contracts'
import type { UIMessage } from 'ai'

import { lastKnown } from '@/lib/reads/last-known'

const CONVERSATIONS_KEPT = 20

const conversations = lastKnown<UIMessage[]>(CONVERSATIONS_KEPT)
const generals = lastKnown<string>(CONVERSATIONS_KEPT)

// False while the chat only holds what was sent from this tab: the conversation itself is still to be read.
export const isReadBack = (messages: readonly UIMessage[]): boolean => !!messages[0] && engineMessageIdOf(messages[0].id) !== null

export const keptConversation = (sessionId: string): UIMessage[] | null => conversations.get(sessionId) ?? null

export function keepConversation(sessionId: string, messages: UIMessage[]): void {
    if (isReadBack(messages)) conversations.keep(sessionId, lastTurns(messages, MESSAGE_PAGE_TURNS))
}

export const dropKeptConversation = (sessionId: string): void => conversations.drop(sessionId)

// The coworker's General, by coworker.
export const keptGeneral = (agentId: string): string | null => generals.get(agentId) ?? null
export const keepGeneral = (agentId: string, sessionId: string): void => generals.keep(agentId, sessionId)
export const dropKeptGeneral = (agentId: string): void => generals.drop(agentId)

// What was sent from this tab while the conversation was being read follows what was read. The engine may
// have stored the question already: it then shows once. A chat that another read filled meanwhile (a run
// that ended, the tab back in front) left later than this one, and stays as it is.
export function withSent(read: UIMessage[], held: UIMessage[]): UIMessage[] {
    const asked = held[0]
    if (!asked) return read
    if (isReadBack(held)) return held
    const stored = read.at(-1)
    const twice = stored?.role === 'user' && messageText(stored) === messageText(asked)
    return [...(twice ? read.slice(0, -1) : read), ...held]
}
