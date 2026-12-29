import { createContext, useContext, type ReactNode, type RefObject } from 'react'

import type { ManageLock } from '@/auth/access'
import type { AgentView, CoworkerEmailView } from '@rerun/contracts'

export type CoworkerProfile = {
    agentId: string
    isForeman: boolean
    name: string
    view: AgentView | null
    switchedOff: boolean
    boxName: string | null
    email: CoworkerEmailView | null
    // Whether the caller can change the coworker, and why not when they cannot.
    lock: ManageLock
    // Deleting asks a permission of its own.
    deleteLock: ManageLock
    back: () => void
    chat: () => void
    call: (() => void) | null
    rename: () => void
    remove: () => void
    clearError: () => void
    openScreen: () => void
    openLook: () => void
    // Which tab last scrolled the card, how far, and where its tabs sit, so a tab opened from another keeps the tabs in place.
    tabScrollRef: RefObject<{ tab: string; offset: number; tabsY: number }>
    // The page of one tab: the card's top and its tabs above `children`.
    page: (children: ReactNode) => ReactNode
}

export const ProfileContext = createContext<CoworkerProfile | null>(null)

// Inside the tabs of a coworker's card, what every tab shows on top; null on any other page.
export function useCoworkerProfile(): CoworkerProfile | null {
    return useContext(ProfileContext)
}

// The coworker of a tab of its card. A tab opened from the tab bar gets no route params: only the tab
// navigated to does, so the id comes from the card's layout, never from the tab's own params.
export function useProfileOfTab(): CoworkerProfile {
    const profile = useContext(ProfileContext)
    if (!profile) throw new Error('A tab of the coworker card is rendered outside its layout')
    return profile
}
