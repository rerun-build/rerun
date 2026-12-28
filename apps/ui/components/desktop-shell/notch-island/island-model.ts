import type { CrewMember, NotchIslandNotch } from '@rerun/contracts'
import type { PointerEvent as ReactPointerEvent } from 'react'

// The notch of a MacBook, in points: the island is drawn around it, never over the menu bar items
// either side of it. The app measures the real one; this is the size of a 14-inch MacBook Pro's.
export const NOTCH: NotchIslandNotch = { width: 184, height: 32 }

export type IslandPhase = 'rest' | 'open' | 'alert'

// The island's window is a panel that never takes the focus: on a Mac, Chromium sends it a
// `pointerleave` as each click is let go, with the pointer still on the island. Believed, it folds the
// island and lets the next click through to the app under it, so a double click never lands.
export function pointerStillOnIsland(event: { clientX: number; clientY: number }): boolean {
    return document.elementFromPoint?.(event.clientX, event.clientY)?.closest('[data-island-shape]') != null
}

// What a coworker asks from the island: a yes or no, or a question with its options. `open`: a request
// the island cannot answer (several questions, a secret, an app to connect), opened in the app instead.
// `busy`: read or being sent, its buttons wait.
export type IslandRequest = { id: string; agentId: string; name: string; status: 'awaiting_approval' | 'awaiting_question'; text: string; options?: string[]; open?: boolean; busy?: boolean }

export type IslandDone = { id: string; agentId: string; name: string; title: string }

// The one thing that opens the island on its own: a request comes in, or a run ends.
export type IslandAlert = { kind: 'request'; request: IslandRequest } | { kind: 'done'; done: IslandDone }

export type IslandProps = {
    crew: CrewMember[]
    // On a screen without a notch, the open bar shows a grip in the middle of its top row: dragged along
    // the top edge (`onGrab`), double clicked to put the bar back in the middle (`onRecentre`).
    movable?: boolean
    onGrab?: (event: ReactPointerEvent) => void
    onRecentre?: () => void
    alert?: IslandAlert | null
    // False on a screen without a notch: a small floating bar under the top edge.
    hasNotch?: boolean
    // The notch as measured on the screen; `NOTCH` without it.
    notch?: NotchIslandNotch
    // The Quick ask shortcut, as keycaps; null when the person turned it off.
    askShortcut?: string | null
    onOpenMember?: (member: CrewMember) => void
    onAnswer?: (request: IslandRequest, answer: string) => void
    onOpenRequest?: (request: IslandRequest) => void
    // Folds the island away without answering: the request still waits in the app.
    onDismiss?: (request: IslandRequest) => void
    onOpenDone?: (done: IslandDone) => void
    onAsk?: () => void
}

export type IslandSize = { width: number; height: number; radius: number }

export const SPRING = { type: 'spring', stiffness: 420, damping: 34, mass: 0.9 } as const

export function sinceMs(since: string | null, now: number) {
    return since ? Math.max(0, now - Date.parse(since)) : 0
}
