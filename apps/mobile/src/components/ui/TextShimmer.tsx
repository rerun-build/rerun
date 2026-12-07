import { cloneElement, useEffect, useId, useState, type ReactElement } from 'react'
import { StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'

import { READING_SIGN } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'

import { MaskedView } from './MaskedView'

const SWEEP_MS = 2000
const BAND_WIDTH = 56

type TextElement = ReactElement<{ style?: StyleProp<TextStyle> }>

// The web's TextShimmer: the text in muted ink, a band of full ink crossing it from start to end, again
// and again. The text itself stays in place, see-through, so it keeps its size, its lines and its voice.
export function TextShimmer({ children, active = true, style }: { children: TextElement; active?: boolean; style?: StyleProp<ViewStyle> }) {
    const theme = useTheme()
    const reducedMotion = useReducedMotion()
    const gradientId = `shimmer${useId().replace(/[^a-zA-Z0-9]/g, '')}`
    const [width, setWidth] = useState(0)
    const progress = useSharedValue(0)
    const sweeping = active && !reducedMotion

    useEffect(() => {
        if (!sweeping || width === 0) return
        progress.value = 0
        progress.value = withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.linear }), -1, false)
        return () => cancelAnimation(progress)
    }, [sweeping, width, progress])

    const band = useAnimatedStyle(() => ({ transform: [{ translateX: READING_SIGN * (-BAND_WIDTH + progress.value * (width + BAND_WIDTH)) }] }))

    if (!sweeping) return <View style={style}>{children}</View>

    return (
        <View style={style} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            {cloneElement(children, { style: [children.props.style, { color: 'transparent' }] })}
            <MaskedView pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill} maskElement={children}>
                <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.mutedForeground }]} />
                <Animated.View style={[styles.band, band]}>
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
            </MaskedView>
        </View>
    )
}

const styles = StyleSheet.create({ band: { position: 'absolute', top: 0, bottom: 0, left: 0, width: BAND_WIDTH } })
