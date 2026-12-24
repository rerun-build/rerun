import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { interpolate, runOnJS, useAnimatedProps, useAnimatedReaction, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const LINE = 16
// The share of the pull over which the cue fades in.
const FADE_IN = 0.3
// The ring of dots: its side, how many dots and their radius, and how faint a dot is before it lights.
const RING = 40
const DOTS = 14
const DOT = 1.6
const UNLIT = 0.22

/**
 * Under the last message of the thread, shown only while the thread is pulled, as Messenger does: at
 * rest it takes no room and is not drawn at all. The thread that rises uncovers it, the dots of its
 * ring light one by one with the finger, and the line turns into "Release…" once the pull is full.
 */
export function NewThreadPullHint({ progress }: { progress: SharedValue<number> }) {
    const [pulling, setPulling] = useState(false)
    useAnimatedReaction(
        () => progress.value > 0,
        (now, before) => {
            if (now !== before) runOnJS(setPulling)(now)
        },
    )
    const fade = useAnimatedStyle(() => ({ opacity: interpolate(progress.value, [0, FADE_IN], [0, 1], 'clamp') }))
    // Out of the thread's flow: neither the gap between its blocks nor the height of its content counts it.
    return (
        <Animated.View testID="new-thread-pull" pointerEvents="none" style={[{ position: 'absolute', top: '100%', left: 0, right: 0, paddingTop: spacing.xl }, fade]}>
            {pulling && <PullCue progress={progress} />}
        </Animated.View>
    )
}

// A large ring centred over the line, its disc filling once full.
function PullCue({ progress }: { progress: SharedValue<number> }) {
    const theme = useTheme()
    const full = useDerivedValue<number>(() => withTiming(progress.value >= 1 ? 1 : 0, { duration: MOTION.fast }))
    const disc = useAnimatedStyle(() => ({ opacity: full.value, transform: [{ scale: 0.6 + 0.4 * full.value }] }))
    const dim = useAnimatedStyle(() => ({ opacity: 1 - full.value }))
    const inverted = useAnimatedStyle(() => ({ opacity: full.value }))
    return (
        <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }}>
                <Animated.View style={[StyleSheet.absoluteFill, { margin: 6, borderRadius: RING / 2, backgroundColor: theme.foreground }, disc]} />
                <DotRing progress={progress} />
                <View style={{ width: 16, height: 16 }}>
                    <Animated.View style={[StyleSheet.absoluteFill, dim]}>
                        <Icon name="square-pen" size={16} color={theme.foreground} />
                    </Animated.View>
                    <Animated.View style={[StyleSheet.absoluteFill, inverted]}>
                        <Icon name="square-pen" size={16} color={theme.background} />
                    </Animated.View>
                </View>
            </View>
            <PullLines progress={full} />
        </View>
    )
}

// "Swipe up…" while the pull is short of full, "Release…" once it is. Both stay in the flow, one over
// the other, so the row is as wide as the longer one.
function PullLines({ progress: full }: { progress: SharedValue<number> }) {
    const t = useTranslations('mobileChat.newThreadPull')
    const muted = useAnimatedStyle(() => ({ opacity: 1 - full.value }))
    const sharp = useAnimatedStyle(() => ({ opacity: full.value }))
    return (
        <View style={{ alignItems: 'center' }}>
            <Animated.View style={muted}>
                <AppText variant="caption" tone="muted" numberOfLines={1} style={{ lineHeight: LINE }}>
                    {t('hint')}
                </AppText>
            </Animated.View>
            <Animated.View style={[{ marginTop: -LINE }, sharp]}>
                <AppText variant="caption" medium numberOfLines={1} style={{ lineHeight: LINE }}>
                    {t('release')}
                </AppText>
            </Animated.View>
        </View>
    )
}

// The ring of dots: each lights once the pull has passed its share, from the top, clockwise.
function DotRing({ progress }: { progress: SharedValue<number> }) {
    const theme = useTheme()
    const radius = RING / 2 - DOT
    return (
        <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
            {Array.from({ length: DOTS }, (_, index) => {
                const angle = (index / DOTS) * 2 * Math.PI - Math.PI / 2
                return <RingDot key={index} lightsAt={(index + 1) / DOTS} progress={progress} cx={RING / 2 + radius * Math.cos(angle)} cy={RING / 2 + radius * Math.sin(angle)} r={DOT} color={theme.foreground} />
            })}
        </Svg>
    )
}

function RingDot({ lightsAt, progress, cx, cy, r, color }: { lightsAt: number; progress: SharedValue<number>; cx: number; cy: number; r: number; color: string }) {
    const lit = useDerivedValue<number>(() => withTiming(progress.value >= lightsAt - 0.001 ? 1 : 0, { duration: MOTION.fast }))
    const props = useAnimatedProps(() => ({ fillOpacity: UNLIT + (1 - UNLIT) * lit.value }))
    return <AnimatedCircle cx={cx} cy={cy} r={r} fill={color} animatedProps={props} />
}
