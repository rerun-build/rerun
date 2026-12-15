import { useEffect, useId } from 'react'
import { Platform, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { Easing, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg'

import type { CallPhase } from './session'

// The light of the call runs around the edge of the screen, like Siri's: three colours turning, the
// colour of the moment (ringing, listening, working, answering) fading in over the last one, swelling
// with the voice on a damped spring that follows the flow of speech rather than each syllable.
export type CallMoment = Exclude<CallPhase, 'blocked'>

const MOMENTS: readonly CallMoment[] = ['ringing', 'listening', 'thinking', 'speaking']
// One turn of the colours, in milliseconds: faster while the coworker works.
const TURN_MS: Record<CallMoment, number> = { ringing: 5200, listening: 7000, thinking: 2600, speaking: 6000 }
// How much the light swells with the voice.
const LIGHT_GAIN: Record<CallMoment, number> = { ringing: 0.6, listening: 0.55, thinking: 0.4, speaking: 1 }
const FADE_MS = 1200
const LIGHT_SPRING = { damping: 26, stiffness: 90, overshootClamping: true }
// The dark that covers the middle of the screen, from fully clear at the edge to fully dark inside:
// the halo (34 pt) and the light itself (12 pt), and the wave the voice pushes in, up to 70 pt more.
const HALO = 34
const LIGHT = 12
const WAVE = 70
const CORNER = Platform.OS === 'ios' ? 54 : 32

// A soft disc of light, `color` at its heart and gone at its edge.
export function Glow({ color, size, opacity = 1, style }: { color: string; size: number; opacity?: number; style?: StyleProp<ViewStyle> }) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    return (
        <View pointerEvents="none" style={[{ position: 'absolute', width: size, height: size }, style]}>
            <Svg width="100%" height="100%">
                <Defs>
                    <RadialGradient id={id} cx="50%" cy="50%" r="50%">
                        <Stop offset="0" stopColor={color} stopOpacity={opacity} />
                        <Stop offset="0.45" stopColor={color} stopOpacity={opacity * 0.45} />
                        <Stop offset="1" stopColor={color} stopOpacity={0} />
                    </RadialGradient>
                </Defs>
                <Rect width="100%" height="100%" fill={`url(#${id})`} />
            </Svg>
        </View>
    )
}

// Three discs of colour on a wheel larger than the screen: turned, each one sweeps along the edges.
function ColourWheel({ colors, shown, diameter }: { colors: readonly string[]; shown: boolean; diameter: number }) {
    const opacity = useSharedValue(shown ? 1 : 0)
    useEffect(() => {
        opacity.set(withTiming(shown ? 1 : 0, { duration: FADE_MS, easing: Easing.inOut(Easing.quad) }))
    }, [shown, opacity])
    const style = useAnimatedStyle(() => ({ opacity: opacity.get() }))
    const blob = diameter * 0.62
    return (
        <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
            {colors.map((color, index) => {
                const angle = (index / colors.length) * Math.PI * 2
                const reach = diameter * 0.3
                return <Glow key={index} color={color} size={blob} style={{ left: diameter / 2 + Math.cos(angle) * reach - blob / 2, top: diameter / 2 + Math.sin(angle) * reach - blob / 2 }} />
            })}
        </Animated.View>
    )
}

// The background over the middle of the screen, clear at the very edge and opaque `HALO + LIGHT` in:
// four strips and four corners of gradient around a solid centre, which hide the colours everywhere
// but along the edges. Gradients rather than rings: rings leave a line of the background between two.
const FADE_STOPS = Array.from({ length: 13 }, (_, index) => index / 12)

// react-native-svg reads the stops of a gradient among its direct children: an array, not a component.
function fadeStops(color: string, inward: boolean) {
    return FADE_STOPS.map(offset => {
        const depth = inward ? offset : 1 - offset
        // Flat at both ends: a curve that reaches the opaque middle with a slope draws its outline.
        return <Stop key={offset} offset={offset} stopColor={color} stopOpacity={depth * depth * (3 - 2 * depth)} />
    })
}

function EdgeMask({ width, height, background }: { width: number; height: number; background: string }) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    const inner = HALO + LIGHT
    const middleWidth = width - inner * 2
    const middleHeight = height - inner * 2
    const corners = [
        { x: 0, y: 0, cx: inner, cy: inner },
        { x: width - inner, y: 0, cx: width - inner, cy: inner },
        { x: 0, y: height - inner, cx: inner, cy: height - inner },
        { x: width - inner, y: height - inner, cx: width - inner, cy: height - inner },
    ]
    return (
        <Svg pointerEvents="none" width={width} height={height} style={StyleSheet.absoluteFill}>
            <Defs>
                <LinearGradient id={`${id}t`} x1="0" y1="0" x2="0" y2="1">
                    {fadeStops(background, true)}
                </LinearGradient>
                <LinearGradient id={`${id}b`} x1="0" y1="1" x2="0" y2="0">
                    {fadeStops(background, true)}
                </LinearGradient>
                <LinearGradient id={`${id}l`} x1="0" y1="0" x2="1" y2="0">
                    {fadeStops(background, true)}
                </LinearGradient>
                <LinearGradient id={`${id}r`} x1="1" y1="0" x2="0" y2="0">
                    {fadeStops(background, true)}
                </LinearGradient>
                {corners.map((corner, index) => (
                    <RadialGradient key={index} id={`${id}c${index}`} gradientUnits="userSpaceOnUse" cx={corner.cx} cy={corner.cy} r={inner} fx={corner.cx} fy={corner.cy}>
                        {fadeStops(background, false)}
                    </RadialGradient>
                ))}
            </Defs>
            {/* One point under the strips: Android antialiases where two shapes meet, and left a hairline there. */}
            <Rect x={inner - 1} y={inner - 1} width={middleWidth + 2} height={middleHeight + 2} fill={background} />
            <Rect x={inner} y={0} width={middleWidth} height={inner} fill={`url(#${id}t)`} />
            <Rect x={inner} y={height - inner} width={middleWidth} height={inner} fill={`url(#${id}b)`} />
            <Rect x={0} y={inner} width={inner} height={middleHeight} fill={`url(#${id}l)`} />
            <Rect x={width - inner} y={inner} width={inner} height={middleHeight} fill={`url(#${id}r)`} />
            {corners.map((corner, index) => (
                <Rect key={index} x={corner.x} y={corner.y} width={inner} height={inner} fill={`url(#${id}c${index})`} />
            ))}
        </Svg>
    )
}

type CallLightProps = { moment: CallMoment; colors: Record<CallMoment, readonly string[]>; swell: SharedValue<number>; background: string }

export function CallLight({ moment, colors, swell, background }: CallLightProps) {
    const { width, height } = useWindowDimensions()
    const reducedMotion = useReducedMotion()
    const diameter = Math.hypot(width, height) * 1.15
    const turn = useSharedValue(0)
    const speed = useSharedValue(360 / TURN_MS[moment])

    useEffect(() => {
        speed.set(withTiming(360 / TURN_MS[moment], { duration: FADE_MS }))
    }, [moment, speed])

    useFrameCallback(frame => {
        if (reducedMotion) return
        turn.set((turn.get() + (frame.timeSincePreviousFrame ?? 16) * speed.get()) % 360)
    })

    const wheel = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get()}deg` }] }))
    // The dark of the middle draws back as the voice swells, the light moving in by up to WAVE.
    const mask = useAnimatedStyle(() => {
        const inset = swell.get() * WAVE
        return { transform: [{ scaleX: 1 - (inset * 2) / width }, { scaleY: 1 - (inset * 2) / height }] }
    })

    return (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background, overflow: 'hidden', borderRadius: CORNER }]}>
            <Animated.View style={[{ position: 'absolute', width: diameter, height: diameter, left: (width - diameter) / 2, top: (height - diameter) / 2 }, wheel]}>
                {MOMENTS.map(each => (
                    <ColourWheel key={each} colors={colors[each]} shown={each === moment} diameter={diameter} />
                ))}
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, mask]}>
                <EdgeMask width={width} height={height} background={background} />
            </Animated.View>
        </View>
    )
}

// The coworker in the middle: it rises and grows a little with its own voice, on a slower spring
// than the light, and barely moves while the caller talks.
const BUDDY_SPRING = { damping: 30, stiffness: 55, overshootClamping: true }
const BUDDY_GAIN: Record<CallMoment, number> = { ringing: 0.35, listening: 0.2, thinking: 0.35, speaking: 1 }
const BUDDY_RISE = 6
const BUDDY_GROW = 0.04

export function useBuddyMotion(lift: SharedValue<number>) {
    return useAnimatedStyle(() => ({ transform: [{ translateY: -lift.get() * BUDDY_RISE }, { scale: 1 + lift.get() * BUDDY_GROW }] }))
}

// The loudness of the call (0 to 1, the caller's voice or the coworker's) as the light and the
// coworker follow it, each on its own spring. With reduced motion, both stay still.
export function useCallSwell(moment: CallMoment) {
    const reducedMotion = useReducedMotion()
    const light = useSharedValue(0)
    const buddy = useSharedValue(0)
    const follow = (level: number) => {
        if (reducedMotion) return
        light.set(withSpring(level * LIGHT_GAIN[moment], LIGHT_SPRING))
        buddy.set(withSpring(level * BUDDY_GAIN[moment], BUDDY_SPRING))
    }
    return { light, buddy, follow }
}
