import * as SecureStore from 'expo-secure-store'
import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { FadeIn, FadeOut, SlideInLeft, SlideInRight, SlideOutLeft, SlideOutRight } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { HomeScreen } from '@/components/home/HomeScreen'
import { SideRail } from '@/components/home/SideRail'
import { PaneSizeProvider } from '@/components/layout/PaneSize'
import { ProvideSide, type SideControl } from '@/components/layout/SideShell'
import { isSplit, railMode, RAIL_COLUMN_WIDTH, RAIL_OVERLAY_WIDTH, sidebarWidth } from '@/components/layout/split'
import { RIGHT_TO_LEFT } from '@/lib/reading-direction'
import { useSystemBack } from '@/lib/system-back'
import { useTheme } from '@/theme/theme'

const DOCKED_KEY = 'rerun.rail-docked'

function readDocked(): boolean {
    try {
        return SecureStore.getItem(DOCKED_KEY) !== 'no'
    } catch {
        return true
    }
}

// The coworker list beside the stack when the window is wide enough (an iPad, an unfolded iPhone Duo),
// the stack alone otherwise. The stack keeps its place in the tree either way, so folding the phone or
// resizing the window never resets the conversation on screen.
// The Home's rail: a column before the list on a wide window, folded and unfolded by ☰ and kept so on the
// device; over the list and the conversation, under a veil, on a narrower one.
export function SplitShell({ enabled, children }: { enabled: boolean; children: ReactNode }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const { width } = useWindowDimensions()
    const split = enabled && isSplit(width)
    const mode = railMode(width)
    const [docked, setDocked] = useState(readDocked)
    const [overlay, setOverlay] = useState(false)

    const control = useMemo<SideControl>(() => {
        if (mode === 'column') {
            const keep = (value: boolean) => {
                setDocked(value)
                SecureStore.setItem(DOCKED_KEY, value ? 'yes' : 'no')
            }
            return { open: docked, show: () => keep(true), hide: () => keep(false), docked: true }
        }
        return { open: overlay, show: () => setOverlay(true), hide: () => setOverlay(false) }
    }, [mode, docked, overlay])

    const overlayShown = split && mode === 'overlay' && overlay
    useSystemBack(overlayShown, control.hide)

    return (
        <ProvideSide control={control}>
            <View style={{ flex: 1, flexDirection: 'row', backgroundColor: theme.background }}>
                {split && mode === 'column' && docked && (
                    <PaneSizeProvider side="sidebar" style={{ flex: 0, width: RAIL_COLUMN_WIDTH, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: theme.border }}>
                        <SideRail />
                    </PaneSizeProvider>
                )}
                {split && (
                    <PaneSizeProvider side="sidebar" style={{ flex: 0, width: sidebarWidth(width), borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: theme.border }}>
                        <HomeScreen sidebar />
                    </PaneSizeProvider>
                )}
                <PaneSizeProvider side="detail">{children}</PaneSizeProvider>
                {overlayShown && (
                    <>
                        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(200)} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.25)' }]}>
                            <Pressable accessibilityRole="button" accessibilityLabel={t('rail.close')} onPress={control.hide} style={StyleSheet.absoluteFill} />
                        </Animated.View>
                        <Animated.View
                            entering={(RIGHT_TO_LEFT ? SlideInRight : SlideInLeft).duration(260)}
                            exiting={(RIGHT_TO_LEFT ? SlideOutRight : SlideOutLeft).duration(220)}
                            style={{ position: 'absolute', top: 0, bottom: 0, start: 0, width: RAIL_OVERLAY_WIDTH, backgroundColor: theme.background, shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 40, shadowOffset: { width: 8, height: 0 } }}
                        >
                            <PaneSizeProvider side="sidebar">
                                <SideRail />
                            </PaneSizeProvider>
                        </Animated.View>
                    </>
                )}
            </View>
        </ProvideSide>
    )
}
