import { Stack } from 'expo-router'

import { sheetOptions } from '@/components/layout/sheet-options'
import { useColorSchemeName } from '@/theme/theme'

// The labs of the design work: one group the root layout opens in development builds only, so a lab
// added here can never be reached from a build of the stores.
export default function LabLayout() {
    const scheme = useColorSchemeName()
    return (
        <Stack screenOptions={{ headerShown: false }}>
            <Stack.Screen name="lab-splash" options={{ animation: 'none', gestureEnabled: true }} />
            <Stack.Screen name="lab-threads-sheet" options={sheetOptions(scheme, [0.6, 1])} />
            <Stack.Screen name="lab-providers" options={sheetOptions(scheme, [1])} />
        </Stack>
    )
}
