import { machineMoodTone, type MachineMood } from '@rerun/contracts'
import { View } from 'react-native'

import { useTheme } from '@/theme/theme'
import { radius } from '@/theme/tokens'

export function MoodDot({ mood }: { mood: MachineMood }) {
    const theme = useTheme()
    const colors = { success: theme.success, warning: theme.warning, destructive: theme.destructive, brand: theme.brandText, muted: theme.mutedForeground }
    return <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors[machineMoodTone(mood)] }} />
}
