import { View, type StyleProp, type ViewStyle } from 'react-native'

import { badgeLabel } from '@/components/inbox/inbox'
import { AppText } from '@/components/ui/AppText'
import { useTheme } from '@/theme/theme'

const BADGE = 20

// The red count of what waits: on the bell, on the Brain's proposals.
export function CountBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
    const theme = useTheme()
    const label = badgeLabel(count)
    return (
        <View pointerEvents="none" style={[{ width: BADGE, height: BADGE, borderRadius: BADGE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.destructive }, style]}>
            <AppText variant="caption" medium maxFontSizeMultiplier={1} style={{ color: '#ffffff', fontSize: label.length > 2 ? 8 : 11, lineHeight: 13, fontVariant: ['tabular-nums'] }}>
                {label}
            </AppText>
        </View>
    )
}
