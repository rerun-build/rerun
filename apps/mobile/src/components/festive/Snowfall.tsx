import { useEffect } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated'

import { hashUnit } from '@/components/buddy/look'
import { useTheme } from '@/theme/theme'

// Ported from apps/ui/components/festive/Snowfall: fine flakes falling over every screen, behind
// nothing and in front of everything, without catching a touch. Fewer than on a computer: each one is
// a view the phone moves every frame.
const FLAKES = 22
const SIZE: [number, number] = [2, 5]
const FALL_SECONDS: [number, number] = [14, 26]
const SWAY: [number, number] = [8, 24]
const OPACITY: [number, number] = [0.45, 1]
const SNOW = { light: 'rgba(150, 165, 190, 0.5)', dark: 'rgba(255, 255, 255, 0.62)' }

const between = ([low, high]: [number, number], unit: number) => low + (high - low) * unit

type Flake = { left: number; size: number; fall: number; sway: number; swayFor: number; start: number; opacity: number }

// The same flakes on every render, so a re-render never reshuffles the sky.
const FLAKE_LIST: Flake[] = Array.from({ length: FLAKES }, (_, i) => {
    const key = `flurry-${i}`
    return {
        left: hashUnit(key, 1),
        size: between(SIZE, hashUnit(key, 3)),
        fall: between(FALL_SECONDS, hashUnit(key, 2)) * 1000,
        sway: between(SWAY, hashUnit(key, 4)),
        swayFor: (3 + hashUnit(key, 5) * 4) * 1000,
        start: hashUnit(key, 6),
        opacity: between(OPACITY, hashUnit(key, 7)),
    }
})

// Gone for whoever asked their phone to reduce motion.
export function Snowfall() {
    const reducedMotion = useReducedMotion()
    const { width, height } = useWindowDimensions()
    const { scheme } = useTheme()
    if (reducedMotion) return null
    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {FLAKE_LIST.map((flake, i) => (
                <FallingFlake key={i} flake={flake} width={width} height={height} color={SNOW[scheme]} />
            ))}
        </View>
    )
}

function FallingFlake({ flake, width, height, color }: { flake: Flake; width: number; height: number; color: string }) {
    const fall = useSharedValue(flake.start)
    const sway = useSharedValue(0)
    useEffect(() => {
        const linear = { easing: Easing.linear }
        fall.value = withSequence(withTiming(1, { duration: (1 - flake.start) * flake.fall, ...linear }), withRepeat(withSequence(withTiming(0, { duration: 0 }), withTiming(1, { duration: flake.fall, ...linear })), -1))
        sway.value = withRepeat(withTiming(1, { duration: flake.swayFor, easing: Easing.inOut(Easing.sin) }), -1, true)
        return () => {
            cancelAnimation(fall)
            cancelAnimation(sway)
        }
    }, [fall, sway, flake])
    const moving = useAnimatedStyle(() => ({
        transform: [{ translateX: (sway.value * 2 - 1) * flake.sway }, { translateY: -flake.size * 2 + fall.value * (height + flake.size * 4) }],
    }))
    return <Animated.View style={[{ position: 'absolute', top: 0, left: flake.left * width, width: flake.size, height: flake.size, borderRadius: flake.size / 2, opacity: flake.opacity, backgroundColor: color }, moving]} />
}
