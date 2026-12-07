import { needsHuman, type SessionStatus } from '@rerun/contracts'

export type ConversationState = 'needs-you' | 'running' | 'new' | 'earlier'

// `status` and `unseen` are absent for a hub older than them: such a conversation reads as Earlier.
type Stateful = { status?: SessionStatus; unseen?: boolean }

export function stateOf({ status, unseen }: Stateful): ConversationState {
    if (status && needsHuman(status)) return 'needs-you'
    if (status === 'working') return 'running'
    if (unseen) return 'new'
    return 'earlier'
}
