import { Pressable, type StyleProp, type ViewStyle } from 'react-native'
import Animated from 'react-native-reanimated'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// Stands where the row of recent photos would be.
export function PhotosTile({ label, disabled, onPress, style }: { label: string; disabled: boolean; onPress: () => void; style: StyleProp<ViewStyle> }) {
    const theme = useTheme()
    return (
        <Animated.View entering={FADE_IN} style={style}>
            <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} style={({ pressed }) => ({ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: theme.scheme === 'dark' ? theme.muted : theme.background, opacity: disabled ? 0.4 : pressed ? 0.5 : 1 })}>
                <Icon name="images" size={22} color={theme.foreground} />
                <AppText variant="footnote" medium numberOfLines={2} maxFontSizeMultiplier={1.3} style={{ textAlign: 'center' }}>
                    {label}
                </AppText>
            </Pressable>
        </Animated.View>
    )
}
