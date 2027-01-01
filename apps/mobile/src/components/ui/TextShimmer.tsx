import { cloneElement, useId, useState, type ReactElement } from 'react'
import { Animated, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import { useReducedMotion } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { READING_SIGN } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'

import { MaskedView } from './MaskedView'
import { useLoop } from './useLoop'

const SWEEP_MS = 2000
const BAND_WIDTH = 56

type TextElement = ReactElement<{ style?: StyleProp<TextStyle> }>

// The band of full ink, crossing `width` from start to end.
function Sweep({ width, phase }: { width: number; phase: number }) {
    const theme = useTheme()
    const gradientId = `shimmer${useId().replace(/[^a-zA-Z0-9]/g, '')}`
    const progress = useLoop(SWEEP_MS, phase)
    const translateX = progress.interpolate({ inputRange: [0, 1], outputRange: [READING_SIGN * -BAND_WIDTH, READING_SIGN * width] })
    return (
        <Animated.View style={[styles.band, { transform: [{ translateX }] }]}>
            <Svg width="100%" height="100%">
                <Defs>
                    <LinearGradient id={gradientId} x1="0" y1="0" x2="1" y2="0">
                        <Stop offset="0" stopColor={theme.foreground} stopOpacity={0} />
                        <Stop offset="0.5" stopColor={theme.foreground} stopOpacity={1} />
                        <Stop offset="1" stopColor={theme.foreground} stopOpacity={0} />
                    </LinearGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#${gradientId})`} />
            </Svg>
        </Animated.View>
    )
}

// The web's TextShimmer: the text in muted ink, a band of full ink crossing it from start to end, again
// and again, `phase` (0 to 1) of its way ahead of the others. The text itself stays in place, see-through, so it
// keeps its size, its lines and its voice.
export function TextShimmer({ children, active = true, phase = 0, style }: { children: TextElement; active?: boolean; phase?: number; style?: StyleProp<ViewStyle> }) {
    const theme = useTheme()
    const reducedMotion = useReducedMotion()
    const [width, setWidth] = useState(0)
    const sweeping = active && !reducedMotion

    if (!sweeping) return <View style={style}>{children}</View>

    return (
        <View style={style} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            {cloneElement(children, { style: [children.props.style, { color: 'transparent' }] })}
            <MaskedView pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} maskElement={children}>
                <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.mutedForeground }]} />
                <Sweep width={width} phase={phase} />
            </MaskedView>
        </View>
    )
}

const styles = StyleSheet.create({ band: { position: 'absolute', top: 0, bottom: 0, left: 0, width: BAND_WIDTH } })
