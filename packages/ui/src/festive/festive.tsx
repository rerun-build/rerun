'use client'

import { createContext, useContext, type ReactNode } from 'react'

// Whether the season dresses the app's mascots: every coworker in a Santa hat, the Chief of Staff as
// Santa in his red suit. Off by default: a buddy or an orb drawn outside a provider wears its usual look.
const FestiveContext = createContext(false)

export function FestiveProvider({ dressed, children }: { dressed: boolean; children: ReactNode }) {
    return <FestiveContext.Provider value={dressed}>{children}</FestiveContext.Provider>
}

export function useFestive(): boolean {
    return useContext(FestiveContext)
}
