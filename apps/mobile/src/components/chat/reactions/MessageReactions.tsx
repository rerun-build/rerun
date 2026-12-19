import { reactionChipsOf } from '@rerun/contracts'
import type { UIMessage } from 'ai'
import { createContext, use, type ReactNode } from 'react'

import { ReactionChips } from './ReactionChips'
import { reactionsOf } from './reactions'

type ReactionsScope = { memberId: string | null; onToggle: (message: UIMessage, emoji: string) => void; onShowAll: (message: UIMessage) => void }

const Scope = createContext<ReactionsScope | null>(null)

export function ReactionsProvider({ value, children }: { value: ReactionsScope; children: ReactNode }) {
    return <Scope value={value}>{children}</Scope>
}

// The emojis set on a message, under it, in a conversation that takes reactions.
export function MessageReactions({ message }: { message: UIMessage }) {
    const scope = use(Scope)
    const reactions = reactionsOf(message)
    if (!scope || reactions.length === 0) return null
    return <ReactionChips reactions={reactionChipsOf(reactions, scope.memberId)} side={message.role === 'user' ? 'right' : 'left'} onToggle={emoji => scope.onToggle(message, emoji)} onShowAll={() => scope.onShowAll(message)} />
}
