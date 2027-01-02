import type { TerminalExitReason, TerminalHandle } from '@rerun/contracts'

export type TerminalEvents = {
    output: (data: string) => void
    exited: (exit: { exitCode: number | null; reason: TerminalExitReason }) => void
}

export type OpenedTerminal = { title: string; handle: TerminalHandle }
