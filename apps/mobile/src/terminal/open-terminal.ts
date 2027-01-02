import type { TerminalTarget } from '@rerun/contracts'
import { router } from 'expo-router'

// Handed over in memory and not by the route: no link the phone opens can start a shell.
export type TerminalOpen = { target: TerminalTarget; title: string }

let pending: TerminalOpen | null = null

export function openTerminal(open: TerminalOpen) {
    pending = open
    router.push('/terminal')
}

export function takePendingTerminalOpen(): TerminalOpen | null {
    const open = pending
    pending = null
    return open
}
