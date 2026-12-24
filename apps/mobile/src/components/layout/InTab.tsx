import { createContext, use, type ReactNode } from 'react'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import { useIsSplit } from '@/components/layout/PaneSize'

const InTabContext = createContext(false)

// The screen is a tab of the Home: no back button leads anywhere from it.
export function useInTab(): boolean {
    return use(InTabContext)
}

// A screen of the system's tab bar, which floats over its bottom: a safe area of its own, measured on the
// screen's view, counts the bar, so what a screen keeps above the home indicator (a search, a dock lifted
// by the keyboard) sits above the bar. A wide window hides the bar and opens these places from its rail
// instead: a screen of a tab left open when the window widens is no tab anymore (its Back, its Close).
export function InTab({ children }: { children: ReactNode }) {
    const split = useIsSplit()
    return (
        <InTabContext value={!split}>
            <SafeAreaProvider>{children}</SafeAreaProvider>
        </InTabContext>
    )
}
