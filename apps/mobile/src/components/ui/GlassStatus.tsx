import { GLASS_STATUS_DEFAULT_GLYPH, GLASS_STATUS_GLYPHS, GLASS_STATUS_PIXELS, glassStatusStrokeWidth, type GlassStatusGlyph, type GlassStatusSize, type GlassStatusTone } from '@rerun/contracts'
import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { Easing, interpolate, useAnimatedProps, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle, Path } from 'react-native-svg'

import { useTheme } from '@/theme/theme'
import { brand, withAlpha } from '@/theme/tokens'

const FADE_MS = 200
const DRAW_MS = 320
const DELAY_MS = 100
const STROKE_GAP_MS = 120
const DOT_MS = 150
const DOT_GAP_MS = 100

const AnimatedPath = Animated.createAnimatedComponent(Path)
const AnimatedCircle = Animated.createAnimatedComponent(Circle)

function toneColors(tone: GlassStatusTone, theme: ReturnType<typeof useTheme>) {
    const dark = theme.scheme === 'dark'
    switch (tone) {
        case 'brand':
            return { color: brand.base, ink: dark ? brand.soft : brand.base }
        case 'neutral':
            return { color: theme.mutedForeground, ink: theme.mutedForeground }
        default:
            return { color: theme[tone], ink: theme[tone] }
    }
}

function DrawnStroke({ d, length, color, width, clock, start }: { d: string; length: number; color: string; width: number; clock: SharedValue<number>; start: number }) {
    const props = useAnimatedProps(() => ({ strokeDashoffset: length * (1 - interpolate(clock.value, [start, start + DRAW_MS], [0, 1], 'clamp')) }))
    return <AnimatedPath d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" strokeDasharray={length} animatedProps={props} />
}

function FadingDot({ cx, cy, r, color, clock, start }: { cx: number; cy: number; r: number; color: string; clock: SharedValue<number>; start: number }) {
    const props = useAnimatedProps(() => ({ opacity: interpolate(clock.value, [start, start + DOT_MS], [0, 1], 'clamp') }))
    return <AnimatedCircle cx={cx} cy={cy} r={r} fill={color} animatedProps={props} />
}

// The one way the app says how something went, as on the web: a small glass tile tinted by the status.
// Still by default; `animated` fades the tile in and draws the glyph, and a new `replayKey` plays it again.
export function GlassStatus({
    tone = 'brand',
    glyph,
    size = 'sm',
    animated = false,
    replayKey,
    label,
}: {
    tone?: GlassStatusTone
    glyph?: GlassStatusGlyph
    size?: GlassStatusSize
    animated?: boolean
    replayKey?: number
    label?: string
}) {
    const theme = useTheme()
    const dark = theme.scheme === 'dark'
    const reducedMotion = useReducedMotion()
    const play = animated && !reducedMotion
    const pixels = GLASS_STATUS_PIXELS[size]
    const { strokes, dots } = GLASS_STATUS_GLYPHS[glyph ?? GLASS_STATUS_DEFAULT_GLYPH[tone]]
    const { color, ink } = toneColors(tone, theme)
    const strokeWidth = glassStatusStrokeWidth(pixels)
    const total = DELAY_MS + strokes.length * STROKE_GAP_MS + DRAW_MS + dots.length * DOT_GAP_MS + DOT_MS
    const clock = useSharedValue(total)

    useEffect(() => {
        if (!play) {
            clock.value = total
            return
        }
        clock.value = 0
        clock.value = withTiming(total, { duration: total, easing: Easing.linear })
    }, [play, replayKey, total, clock])

    const tile = useAnimatedStyle(() => {
        const shown = interpolate(clock.value, [0, FADE_MS], [0, 1], 'clamp')
        return { opacity: shown, transform: [{ scale: 0.85 + 0.15 * shown }] }
    })

    return (
        <Animated.View
            pointerEvents="none"
            accessible={!!label}
            accessibilityRole={label ? 'image' : undefined}
            accessibilityLabel={label}
            importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
            style={[
                {
                    width: pixels,
                    height: pixels,
                    borderRadius: pixels / 2,
                    overflow: 'hidden',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: withAlpha(color, dark ? 0.14 : 0.1),
                    borderWidth: 1,
                    borderColor: withAlpha(color, 0.45),
                    boxShadow: dark ? 'inset 0 1px 0 rgba(255, 255, 255, 0.12), 0 1px 3px rgba(0, 0, 0, 0.4)' : 'inset 0 1px 0 rgba(255, 255, 255, 0.6), 0 1px 2px rgba(0, 0, 0, 0.08)',
                },
                tile,
            ]}
        >
            <View style={{ position: 'absolute', left: '16%', right: '16%', top: '5%', height: '42%', borderRadius: pixels, backgroundColor: dark ? 'rgba(255, 255, 255, 0.10)' : 'rgba(255, 255, 255, 0.55)' }} />
            <Svg width={pixels * 0.64} height={pixels * 0.64} viewBox="0 0 16 16">
                {strokes.map((stroke, index) => (
                    <DrawnStroke key={stroke.d} d={stroke.d} length={stroke.length} color={ink} width={strokeWidth} clock={clock} start={DELAY_MS + index * STROKE_GAP_MS} />
                ))}
                {dots.map(([cx, cy], index) => (
                    <FadingDot key={`${cx}-${cy}`} cx={cx} cy={cy} r={strokeWidth * 0.62} color={ink} clock={clock} start={DELAY_MS + (strokes.length + index) * DOT_GAP_MS} />
                ))}
            </Svg>
        </Animated.View>
    )
}
