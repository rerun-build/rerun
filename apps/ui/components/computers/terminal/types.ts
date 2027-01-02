import type { TerminalExitReason, TerminalTarget } from '@rerun/contracts'

import type { TerminalSocket } from '@/app/api/_actions/terminal.actions'
import type { Refusal } from '@/hooks/useErrorText'

export type TerminalStatus =
    | { state: 'connecting' }
    | { state: 'live'; title: string }
    // The network went away under it.
    | { state: 'dropped' }
    // `denied`: asking again gives the same answer.
    | { state: 'refused'; refusal: Refusal; denied: boolean }
    | { state: 'over'; reason: TerminalExitReason; exitCode: number | null }

export type TerminalSession = {
    id: string
    target: TerminalTarget
    title: string
    status: TerminalStatus
}

// The socket of one opening: each one asks for its own.
export type ConnectTerminal = () => Promise<TerminalSocket>
