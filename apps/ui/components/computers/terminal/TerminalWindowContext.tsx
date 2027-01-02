'use client'

import type { TerminalTarget } from '@rerun/contracts'
import { createContext, useContext } from 'react'

// `title`: the job, or the machine until its shell says its own name. `from`: what was clicked, so the
// window finds the chat it must leave readable.
export type OpenTerminalRequest = { target: TerminalTarget; title: string; from: HTMLElement | null }

export const TerminalWindowContext = createContext<((request: OpenTerminalRequest) => void) | null>(null)

// Null where no window can open.
export function useOpenTerminal() {
    return useContext(TerminalWindowContext)
}
