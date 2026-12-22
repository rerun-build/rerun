import { createContext, use, useMemo, type ReactNode } from 'react'
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context'

const InTabContext = createContext(false)

// The screen is a tab of the Home: no back button leads anywhere from it.
export function useInTab(): boolean {
    return use(InTabContext)
}

// The tab bar floats over the bottom of its screens: under it, the bottom inset is the bar's height, so
// what a screen keeps above the home indicator (a search, a dock lifted by the keyboard) sits above the bar.
// No bar (`null`, a wide window): the screens stay where they are in the tree, so crossing the width keeps them.
export function InTab({ barHeight, children }: { barHeight: number | null; children: ReactNode }) {
    const insets = useSafeAreaInsets()
    const tabInsets = useMemo(() => (barHeight === null ? insets : { ...insets, bottom: barHeight }), [insets, barHeight])
    return (
        <InTabContext value={barHeight !== null}>
            <SafeAreaInsetsContext.Provider value={tabInsets}>{children}</SafeAreaInsetsContext.Provider>
        </InTabContext>
    )
}
