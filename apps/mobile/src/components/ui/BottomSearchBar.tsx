import { useRef, type ComponentRef, type ReactNode } from 'react'
import { Dimensions, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { useInTab } from '@/components/layout/InTab'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { useKeyboardHeight } from '@/lib/keyboard-height'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

export const BOTTOM_SEARCH_HEIGHT = 52

// `trailing`: a button beside the field, outside its capsule (the Brain's pencil).
type BottomSearchBarProps = { value: string; onChangeText: (text: string) => void; placeholder: string; inset?: number; trailing?: ReactNode }

// Over a tab of the Home, the gap between the search and the tab bar under it.
export const TAB_BAR_GAP = spacing.sm

// The search of a long list, pinned to the bottom on glass as iOS 26 places its own, and riding up
// with the keyboard. The list leaves room under its last row (`BOTTOM_SEARCH_HEIGHT` + the safe area).
export function BottomSearchBar({ value, onChangeText, placeholder, inset = spacing.lg + 4, trailing }: BottomSearchBarProps) {
    const theme = useTheme()
    const t = useTranslations('mobileCommon.actions')
    const safe = useSafeAreaInsets()
    const { height } = useKeyboardHeight()
    const inTab = useInTab()
    const rest = safe.bottom + (inTab ? TAB_BAR_GAP : 0)
    const { gap: underScreen, probe } = useUnderScreen(inTab && Platform.OS === 'android')
    const lifted = useAnimatedStyle(() => ({ bottom: Math.max(rest, height.value + spacing.sm - underScreen.value) }))
    return (
        <>
            {probe}
            <Animated.View style={[{ position: 'absolute', left: inset, right: inset, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }, lifted]}>
                <GlassSurface glassEffectStyle="regular" colorScheme={theme.scheme} isInteractive style={{ flex: 1, height: BOTTOM_SEARCH_HEIGHT, borderRadius: radius.pill, overflow: 'hidden' }}>
                    <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg }}>
                        <Icon name="search" size={19} color={theme.mutedForeground} />
                        <TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={theme.mutedForeground} accessibilityLabel={placeholder} autoCorrect={false} autoCapitalize="none" returnKeyType="search" style={{ flex: 1, fontFamily: fonts.regular, fontSize: 17, color: theme.foreground }} />
                        {value.length > 0 && (
                            <Pressable onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('clear')} hitSlop={10} style={{ width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.mutedForeground }}>
                                <Icon name="x" size={12} bold color={theme.background} />
                            </Pressable>
                        )}
                    </View>
                </GlassSurface>
                {trailing}
            </Animated.View>
        </>
    )
}

// The keyboard's height counts from the bottom of the screen. An Android tab ends above the system's tab
// bar (an iOS tab runs under it): there the search would ride up by the bar's height too, so that much
// is taken off its lift.
function useUnderScreen(measured: boolean) {
    const gap = useSharedValue(0)
    const frame = useRef<ComponentRef<typeof View>>(null)
    const probe = measured ? <View ref={frame} pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={() => frame.current?.measureInWindow((_x, y, _width, height) => (gap.value = Math.max(0, Dimensions.get('screen').height - (y + height))))} /> : null
    return { gap, probe }
}
