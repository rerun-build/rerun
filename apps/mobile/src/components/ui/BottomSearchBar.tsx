import { Pressable, TextInput, View } from 'react-native'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { useKeyboardHeight } from '@/lib/keyboard-height'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

export const BOTTOM_SEARCH_HEIGHT = 52

type BottomSearchBarProps = { value: string; onChangeText: (text: string) => void; placeholder: string; inset?: number }

// The search of a long list, pinned to the bottom on glass as iOS 26 places its own, and riding up
// with the keyboard. The list leaves room under its last row (`BOTTOM_SEARCH_HEIGHT` + the safe area).
export function BottomSearchBar({ value, onChangeText, placeholder, inset = spacing.lg + 4 }: BottomSearchBarProps) {
    const theme = useTheme()
    const t = useTranslations('mobileCommon.actions')
    const safe = useSafeAreaInsets()
    const { height } = useKeyboardHeight()
    const lifted = useAnimatedStyle(() => ({ bottom: Math.max(safe.bottom, height.value + spacing.sm) }))
    return (
        <Animated.View style={[{ position: 'absolute', left: inset, right: inset }, lifted]}>
            <GlassSurface glassEffectStyle="regular" colorScheme={theme.scheme} isInteractive style={{ height: BOTTOM_SEARCH_HEIGHT, borderRadius: radius.pill, overflow: 'hidden' }}>
                <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg }}>
                    <Icon name="search" size={19} color={theme.mutedForeground} />
                    <TextInput
                        value={value}
                        onChangeText={onChangeText}
                        placeholder={placeholder}
                        placeholderTextColor={theme.mutedForeground}
                        accessibilityLabel={placeholder}
                        autoCorrect={false}
                        autoCapitalize="none"
                        returnKeyType="search"
                        style={{ flex: 1, fontFamily: fonts.regular, fontSize: 17, color: theme.foreground }}
                    />
                    {value.length > 0 && (
                        <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('clear')} hitSlop={10} style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.mutedForeground }}>
                            <Icon name="x" size={12} bold color={theme.background} />
                        </Pressable>
                    )}
                </View>
            </GlassSurface>
        </Animated.View>
    )
}
