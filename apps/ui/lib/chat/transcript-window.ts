import { engineMessageIdOf } from '@rerun/contracts'

import type { TranscriptPage, TranscriptTail } from './session-snapshot'

type Identified = { id: string; role: string }

// The message a conversation on screen reads on from once a run moved it: its last message of the
// user the engine already holds. A message streamed in this tab still has the SDK's id, and a reply is
// only ever folded with the turn it belongs to, so this turn and what follows are read whole again.
export function lastEngineUserId(messages: readonly Identified[]): string | null {
    for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].role === 'user' && engineMessageIdOf(messages[i].id)) return messages[i].id
    }
    return null
}

// The conversation as far as the chat has read it: what it holds before `tail.from`, then the tail.
// A tail that starts over (its `from` gone, deleted or edited) replaces everything.
export function withTail<M extends Identified>(held: readonly M[], tail: TranscriptTail): M[] {
    const fresh = tail.messages as unknown as M[]
    if (!tail.from) return fresh
    const at = held.findIndex(message => message.id === tail.from)
    return at < 0 ? fresh : [...held.slice(0, at), ...fresh]
}

// A history read a moment ago, put on screen: the older turns that arrived while it was read stay
// above it.
export function keepOlderTurns<M extends Identified>(live: readonly M[], next: readonly M[]): M[] {
    const first = next[0]
    const at = first ? live.findIndex(message => message.id === first.id) : -1
    return at > 0 ? [...live.slice(0, at), ...next] : [...next]
}

// Older turns read as the person scrolls up, above what the chat holds, never twice.
export function withOlderPage<M extends Identified>(live: readonly M[], page: TranscriptPage): M[] {
    const held = new Set(live.map(message => message.id))
    return [...(page.messages as unknown as M[]).filter(message => !held.has(message.id)), ...live]
}
