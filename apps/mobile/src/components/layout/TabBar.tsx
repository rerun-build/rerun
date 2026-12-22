import type { TabTriggerSlotProps } from 'expo-router/ui'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { bottomBarInset } from '@/components/home/HomeBottomBar'
import { usePaneInsets } from '@/components/layout/PaneSize'
import { Icon, type IconName } from '@/components/ui/Icon'
import { FADE_IN, FADE_OUT } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const PILL_WIDTH = 68
const PILL_HEIGHT = 40
const ICON_SIZE = 24

// From the bottom edge of the screen to the top of the bar, which sits into the home indicator's inset
// as the Home's search does.
export function tabBarHeight(bottomInset: number): number {
    return spacing.xs + PILL_HEIGHT + bottomBarInset(bottomInset)
}

// The Home's tabs, flat on the screen's background like Claude's: icons only, the open one on a grey pill.
// It floats over the bottom of the tab's screen, which keeps its own content above it (`InTab`).
export function TabBar({ hidden = false, children }: { hidden?: boolean; children?: ReactNode }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets()
    if (hidden) return null
    return (
        <View accessibilityRole="tablist" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', paddingTop: spacing.xs, paddingBottom: bottomBarInset(insets.bottom), paddingLeft: pane.left + spacing.sm, paddingRight: pane.right + spacing.sm, backgroundColor: theme.background }}>
            {children}
        </View>
    )
}

type TabButtonProps = Omit<TabTriggerSlotProps, 'ref'> & { icon: IconName; label: string; hidden?: boolean }

// `TabTrigger asChild` hands it whether its tab is open and how to open it.
export function TabButton({ icon, label, hidden = false, isFocused = false, href: _href, style: _style, ...pressable }: TabButtonProps) {
    const theme = useTheme()
    if (hidden) return null
    return (
        <Pressable {...pressable} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: isFocused }} style={{ flex: 1, alignItems: 'center' }}>
            <View style={{ width: PILL_WIDTH, height: PILL_HEIGHT, alignItems: 'center', justifyContent: 'center' }}>
                {isFocused && <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={[StyleSheet.absoluteFill, { borderRadius: radius.pill, backgroundColor: theme.muted }]} />}
                <Icon name={icon} size={ICON_SIZE} bold={isFocused} color={isFocused ? theme.foreground : theme.mutedForeground} />
            </View>
        </Pressable>
    )
}
