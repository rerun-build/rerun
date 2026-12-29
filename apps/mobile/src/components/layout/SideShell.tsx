import { createContext, use, useMemo, useState, type ReactNode } from 'react'
import { Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import Animated, { interpolate, runOnJS, useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated'

import { READING_SIGN } from '@/lib/reading-direction'
import { useSystemBack } from '@/lib/system-back'
import { PaneSizeProvider } from '@/components/layout/PaneSize'
import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// The width of the panel: most of a phone, never more than a column.
function sideWidth(screenWidth: number): number {
    return Math.min(340, Math.round(screenWidth * 0.82))
}

// The strip along the edge that starts the drag while the panel is closed, under the screen's top bar so
// it never covers its buttons. On Android it starts past the system's back gesture, which owns the very edge.
const SIDE_EDGE = 20
const EDGE_START = Platform.OS === 'android' ? 24 : 0
// Past this share of the panel's width a drag opens it on release (or closes it, from open); a flick
// faster than SIDE_FLICK decides on its own.
const SIDE_THRESHOLD = 0.35
const SIDE_FLICK = 600
const SIDE_SPRING = { duration: 420, dampingRatio: 1 } as const
const OPEN_CORNER = 44
const DIM = 0.14

// `docked`: the panel is a column beside the screen, which picking a row of it leaves open.
export type SideControl = { open: boolean; show: () => void; hide: () => void; docked?: boolean }

const SideContext = createContext<SideControl | null>(null)

// The panel of the screen it is called from, or null outside any.
export function useOptionalSide(): SideControl | null {
    return use(SideContext)
}

// Raised on the UI thread when a finger lands on a row that scrolls sideways (HorizontalScroll): a drag
// from anywhere that starts there fails at its first move, so the row keeps the touch. The drag lowers it
// once it ends. Null where no such drag exists.
const RowTouchContext = createContext<SharedValue<boolean> | null>(null)

export function useRowTouch(): SharedValue<boolean> | null {
    return use(RowTouchContext)
}

// For a layout that draws the panel its own way (the iPad's split view).
export function ProvideSide({ control, children }: { control: SideControl; children: ReactNode }) {
    return <SideContext value={control}>{children}</SideContext>
}

type SideShellProps = {
    panel: ReactNode
    // `start` is the left (the right, right to left); `end` the other side.
    edge?: 'start' | 'end'
    // A drag toward the panel's edge opens it from anywhere on the screen, not only from the edge.
    anywhere?: boolean
    closeLabel: string
    children: ReactNode
}

// From anywhere, the drag only takes over past this run sideways and toward the panel, so a scroll or
// a swipe the other way (a bubble pulled to quote it) keeps its own gesture.
const ANYWHERE_START = 14

// The screen sits on top of its panel. Opening it (a button, or a drag from the edge) pushes the screen
// aside as it is, its corners rounded and a little dimmed; a touch on it, a drag back or Android's back
// closes it.
export function SideShell({ panel, edge = 'start', anywhere = false, closeLabel, children }: SideShellProps) {
    const theme = useTheme()
    const { width: screenWidth } = useWindowDimensions()
    const insets = useSafeAreaInsets()
    const width = sideWidth(screenWidth)
    // Where the screen goes on the x axis, which RN never mirrors.
    const sign = READING_SIGN * (edge === 'start' ? 1 : -1)
    const offset = useSharedValue(0)
    const [open, setOpen] = useState(false)

    const settle = (to: boolean, velocity = 0) => {
        'worklet'
        offset.set(withSpring(to ? width : 0, { ...SIDE_SPRING, velocity }))
        runOnJS(setOpen)(to)
    }

    const control = useMemo<SideControl>(
        () => ({
            open,
            show: () => {
                offset.set(withSpring(width, SIDE_SPRING))
                setOpen(true)
            },
            hide: () => {
                offset.set(withSpring(0, SIDE_SPRING))
                setOpen(false)
            },
        }),
        [open, offset, width]
    )

    useSystemBack(open, control.hide)

    const drag = useDrag({ offset, width, sign, fromOpen: open, settle })
    const rowTouched = useSharedValue(false)
    const dragAnywhere = useDrag({ offset, width, sign, fromOpen: false, settle, activeOffsetX: sign * ANYWHERE_START, failOffsetY: [-10, 10], heldBy: rowTouched })

    const screenStyle = useAnimatedStyle(() => {
        const progress = Math.min(1, Math.max(0, offset.get()) / width)
        return { transform: [{ translateX: offset.get() * sign }], borderRadius: interpolate(progress, [0, 0.15], [0, OPEN_CORNER], 'clamp') }
    })
    const dimStyle = useAnimatedStyle(() => ({ opacity: (Math.min(1, Math.max(0, offset.get()) / width)) * DIM }))
    const panelStyle = useAnimatedStyle(() => ({
        transform: [{ translateX: sign * (Math.min(Math.max(offset.get(), 0), width) - width) * 0.3 }],
        opacity: interpolate(offset.get(), [0, width * 0.4], [0, 1], 'clamp'),
    }))

    return (
        <SideContext value={control}>
            <View style={{ flex: 1, backgroundColor: theme.background, overflow: 'hidden' }}>
                <Animated.View accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'} pointerEvents={open ? 'auto' : 'none'} style={[{ position: 'absolute', top: 0, bottom: 0, width }, edge === 'start' ? { start: 0 } : { end: 0 }, panelStyle]}>
                    <PaneSizeProvider side={edge === 'start' ? 'sidebar' : null}>{panel}</PaneSizeProvider>
                </Animated.View>
                <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background, overflow: 'hidden', borderCurve: 'continuous', shadowColor: '#000', shadowOpacity: theme.scheme === 'dark' ? 0.6 : 0.16, shadowRadius: 24, shadowOffset: { width: 0, height: 12 } }, screenStyle]}>
                    {anywhere ? (
                        <GestureDetector gesture={dragAnywhere}>
                            <View style={{ flex: 1 }} accessibilityElementsHidden={open} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
                                <RowTouchContext value={rowTouched}>{children}</RowTouchContext>
                            </View>
                        </GestureDetector>
                    ) : (
                        <View style={{ flex: 1 }} accessibilityElementsHidden={open} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
                            {children}
                        </View>
                    )}
                    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#000' }, dimStyle]} />
                    {open ? (
                        <GestureDetector gesture={drag}>
                            <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={control.hide} style={StyleSheet.absoluteFill} />
                        </GestureDetector>
                    ) : anywhere ? null : (
                        <GestureDetector gesture={drag}>
                            <View style={[{ position: 'absolute', top: insets.top + GLASS_BUTTON_SIZE + spacing.lg, bottom: 0, width: SIDE_EDGE }, edge === 'start' ? { start: EDGE_START } : { end: EDGE_START }]} />
                        </GestureDetector>
                    )}
                </Animated.View>
            </View>
        </SideContext>
    )
}

type DragInput = { offset: SharedValue<number>; width: number; sign: number; fromOpen: boolean; settle: (to: boolean, velocity?: number) => void; activeOffsetX?: number | [number, number]; failOffsetY?: [number, number]; heldBy?: SharedValue<boolean> }

// Follows the finger with a rubber band past either end; on release, past the threshold or on a flick it
// goes the way it was dragged, otherwise back. `heldBy` raised: the drag gives the touch up.
function useDrag({ offset, width, sign, fromOpen, settle, activeOffsetX = [-10, 10], failOffsetY = [-14, 14], heldBy }: DragInput) {
    const start = useSharedValue(0)
    return Gesture.Pan()
        .activeOffsetX(activeOffsetX)
        .failOffsetY(failOffsetY)
        .onBegin(() => {
            start.set(offset.get())
        })
        .onTouchesMove((_, manager) => {
            if (heldBy?.get()) manager.fail()
        })
        .onUpdate(event => {
            const value = start.get() + event.translationX * sign
            offset.set(value > width ? width + (value - width) * 0.12 : value < 0 ? value * 0.12 : value)
        })
        .onEnd(event => {
            const velocity = event.velocityX * sign
            const pass = width * SIDE_THRESHOLD
            if (!fromOpen) return settle((offset.get() > pass && velocity > -SIDE_FLICK) || velocity > SIDE_FLICK, velocity)
            const closing = velocity < -SIDE_FLICK || start.get() - offset.get() > pass
            settle(!closing, velocity)
        })
        .onFinalize(() => {
            heldBy?.set(false)
        })
}
