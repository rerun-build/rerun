import { useEffect, useId, type ReactNode } from 'react'
import { Platform, StyleSheet, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useFrameCallback, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Defs, FeGaussianBlur, Filter, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg'

import type { CallPhase } from './call-phase'

// The light of the call runs along the edge of the screen, like Siri's: a bright thread on the very
// edge, a soft halo inside it and a wide wave the voice pushes in. Three colours turn around the
// screen, the colours of the moment (ringing, listening, working, answering) fading in over the last.
export type CallMoment = Exclude<CallPhase, 'blocked'>

// One turn of the colours, in milliseconds: faster while the coworker works.
const TURN_MS: Record<CallMoment, number> = { ringing: 5200, listening: 7000, thinking: 2600, speaking: 6000 }
// How much the light swells with the voice.
const LIGHT_GAIN: Record<CallMoment, number> = { ringing: 0.6, listening: 0.55, thinking: 0.4, speaking: 1 }
const FADE_MS = 1200
const LIGHT_SPRING = { damping: 26, stiffness: 90, overshootClamping: true }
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

// A stroke on the edge of the screen, blurred inward: `width` is how far it reaches into the screen.
type Stroke = { width: number; opacity: number; blur: number }

const THREAD: Stroke[] = [
    { width: 5, opacity: 0.9, blur: 3 },
    { width: 1.6, opacity: 1, blur: 0 },
]
const HALO: Stroke[] = [
    { width: 34, opacity: 0.85, blur: 26 },
    { width: 12, opacity: 0.7, blur: 9 },
]
const WAVE: Stroke[] = [{ width: 70, opacity: 0.75, blur: 55 }]

// react-native-svg draws no filter on Android: there, a blurred stroke becomes bands of light nested
// from the edge inward, 2 pt apart, whose opacities add up to a light fading out over the same reach.
// Each band keeps the screen's rounded corner on its inner side, the way a blur rounds it.
const BAND_STEP = 2
const BLUR_DRAWN = Platform.OS === 'ios'

function roundedRect(x: number, y: number, width: number, height: number, radius: number): string {
    const r = Math.min(radius, width / 2, height / 2)
    return `M${x + r},${y}H${x + width - r}A${r},${r} 0 0 1 ${x + width},${y + r}V${y + height - r}A${r},${r} 0 0 1 ${x + width - r},${y + height}H${x + r}A${r},${r} 0 0 1 ${x},${y + height - r}V${y + r}A${r},${r} 0 0 1 ${x + r},${y}Z`
}

// The bands of one blurred stroke, widest first: band k reaches `inset` into the screen, and over the
// ring where k bands overlap, the light comes out at `opacity × (1 − depth)²` of the reach.
function bandsOf(stroke: Stroke): { inset: number; opacity: number }[] {
    const reach = stroke.width + stroke.blur
    const count = Math.max(2, Math.round(reach / BAND_STEP))
    const coverage = (band: number) => (band > count ? 0 : stroke.opacity * Math.pow(1 - (band - 0.5) / count, 2))
    return Array.from({ length: count }, (_, index) => {
        const band = count - index
        const opacity = 1 - (1 - coverage(band)) / (1 - coverage(band + 1))
        return { inset: (reach * band) / count, opacity }
    })
}

// The three directions of the gradient that take turns, a third of a turn apart.
const ANGLES = [45, 165, 285]

function EdgeStrokes({ colors, angle, strokes, width, height }: { colors: readonly string[]; angle: number; strokes: Stroke[]; width: number; height: number }) {
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    const edge = roundedRect(0, 0, width, height, CORNER)
    const radians = (angle * Math.PI) / 180
    const dx = Math.cos(radians) / 2
    const dy = Math.sin(radians) / 2
    const blurId = (stroke: Stroke) => `${id}blur${Math.round(stroke.width * 10)}`
    return (
        <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
            <Defs>
                <LinearGradient id={id} x1={0.5 - dx} y1={0.5 - dy} x2={0.5 + dx} y2={0.5 + dy}>
                    {colors.map((color, index) => (
                        <Stop key={index} offset={index / (colors.length - 1)} stopColor={color} />
                    ))}
                </LinearGradient>
                {strokes.map(stroke =>
                    BLUR_DRAWN && stroke.blur > 0 ? (
                        <Filter key={blurId(stroke)} id={blurId(stroke)} x="-20%" y="-20%" width="140%" height="140%">
                            <FeGaussianBlur stdDeviation={stroke.blur} />
                        </Filter>
                    ) : null,
                )}
            </Defs>
            {strokes.map((stroke, index) =>
                BLUR_DRAWN || stroke.blur === 0 ? (
                    // Drawn on the very edge, so only the inner half of each stroke shows.
                    <Rect key={index} x={0} y={0} width={width} height={height} rx={CORNER} ry={CORNER} fill="none" stroke={`url(#${id})`} strokeWidth={stroke.width * 2} strokeOpacity={stroke.opacity} filter={stroke.blur > 0 ? `url(#${blurId(stroke)})` : undefined} />
                ) : (
                    bandsOf(stroke).map(band => <Path key={`${index}-${band.inset}`} d={edge + roundedRect(band.inset, band.inset, width - band.inset * 2, height - band.inset * 2, CORNER)} fillRule="evenodd" fill={`url(#${id})`} fillOpacity={band.opacity} />)
                ),
            )}
        </Svg>
    )
}

function turned(colors: readonly string[], by: number): readonly string[] {
    return colors.map((_, index) => colors[(index + by) % colors.length]!)
}

// One direction of the gradient, its colours turned by a third: the three take turns on the clock,
// so the colours seem to run around the screen.
function FlowTurn({ clock, turn, children }: { clock: SharedValue<number>; turn: number; children: ReactNode }) {
    const style = useAnimatedStyle(() => ({ opacity: 0.5 + 0.5 * Math.sin(clock.get() + (turn * Math.PI * 2) / ANGLES.length) }))
    return (
        <Animated.View renderToHardwareTextureAndroid style={[StyleSheet.absoluteFill, style]}>
            {children}
        </Animated.View>
    )
}

function FlowingEdge({ colors, strokes, clock, width, height }: { colors: readonly string[]; strokes: Stroke[]; clock: SharedValue<number>; width: number; height: number }) {
    return (
        <>
            {ANGLES.map((angle, turn) => (
                <FlowTurn key={angle} clock={clock} turn={turn}>
                    <EdgeStrokes colors={turned(colors, turn)} angle={angle} strokes={strokes} width={width} height={height} />
                </FlowTurn>
            ))}
        </>
    )
}

type CallLightProps = { moment: CallMoment; colors: Record<CallMoment, readonly string[]>; swell: SharedValue<number> }

export function CallLight({ moment, colors, swell }: CallLightProps) {
    const { width, height } = useWindowDimensions()
    const reducedMotion = useReducedMotion()
    const clock = useSharedValue(0)
    const speed = useSharedValue((Math.PI * 2) / TURN_MS[moment])

    useEffect(() => {
        speed.set(withTiming((Math.PI * 2) / TURN_MS[moment], { duration: FADE_MS }))
    }, [moment, speed])

    useFrameCallback(frame => {
        if (reducedMotion) return
        clock.set((clock.get() + (frame.timeSincePreviousFrame ?? 16) * speed.get()) % (Math.PI * 2))
    })

    const wave = useAnimatedStyle(() => ({ opacity: Math.min(0.85, swell.get() * 0.9) }))
    const halo = useAnimatedStyle(() => ({ opacity: Math.min(1, 0.55 + swell.get() * 0.45) }))
    const thread = useAnimatedStyle(() => ({ opacity: Math.min(1, 0.8 + swell.get() * 0.2) }))

    return (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Animated.View key={moment} entering={FadeIn.duration(FADE_MS)} exiting={FadeOut.duration(FADE_MS)} style={StyleSheet.absoluteFill}>
                {!reducedMotion && (
                    <Animated.View style={[StyleSheet.absoluteFill, wave]}>
                        <FlowingEdge colors={colors[moment]} strokes={WAVE} clock={clock} width={width} height={height} />
                    </Animated.View>
                )}
                <Animated.View style={[StyleSheet.absoluteFill, halo]}>
                    <FlowingEdge colors={colors[moment]} strokes={HALO} clock={clock} width={width} height={height} />
                </Animated.View>
                <Animated.View style={[StyleSheet.absoluteFill, thread]}>
                    <FlowingEdge colors={colors[moment]} strokes={THREAD} clock={clock} width={width} height={height} />
                </Animated.View>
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
