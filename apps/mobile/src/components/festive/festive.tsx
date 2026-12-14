import { createContext, useContext, type ReactNode } from 'react'

import { Snowfall } from './Snowfall'
import { useHolidaySeason, useHolidayThemeChoice } from './holiday-theme'

// Ported from packages/ui/src/festive: whether the season dresses the mascots, every coworker in a
// Santa hat and the Chief of Staff as Santa. Off outside the provider.
const FestiveContext = createContext(false)

export function FestiveProvider({ dressed, children }: { dressed: boolean; children: ReactNode }) {
    return <FestiveContext.Provider value={dressed}>{children}</FestiveContext.Provider>
}

export function useFestive(): boolean {
    return useContext(FestiveContext)
}

// The holidays' dress of the app, with the snow over every screen.
export function HolidayTheme({ children }: { children: ReactNode }) {
    const season = useHolidaySeason()
    const [chosen] = useHolidayThemeChoice()
    const dressed = season && chosen
    return (
        <FestiveProvider dressed={dressed}>
            {children}
            {dressed && <Snowfall />}
        </FestiveProvider>
    )
}
