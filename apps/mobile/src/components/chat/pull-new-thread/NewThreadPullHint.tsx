import { StyleSheet, View } from 'react-native'
import Animated, { clamp, useAnimatedProps, useAnimatedStyle, useDerivedValue, withTiming, type SharedValue } from 'react-native-reanimated'
import Svg, { Circle } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const AnimatedCircle = Animated.createAnimatedComponent(Circle)
const SIZE = 16
const STROKE = 1.5
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const LINE = 16

/**
 * Under the last message of the thread, as Instagram's line for disappearing messages: it says what
 * pulling the thread up does. Its dashed ring closes as the thread is pulled, and the line turns into
 * "Release…" once the pull is full.
 */
export function NewThreadPullHint({ progress }: { progress: SharedValue<number> }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.newThreadPull')
    const full = useDerivedValue<number>(() => withTiming(progress.value >= 1 ? 1 : 0, { duration: MOTION.fast }))
    const arc = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - clamp(progress.value, 0, 1)) }))
    const muted = useAnimatedStyle(() => ({ opacity: 1 - full.value }))
    const sharp = useAnimatedStyle(() => ({ opacity: full.value }))
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs + 2 }}>
            <View style={{ width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' }}>
                <Svg width={SIZE} height={SIZE} style={[StyleSheet.absoluteFill, { transform: [{ rotate: '-90deg' }] }]}>
                    <Circle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} stroke={theme.mutedForeground} strokeOpacity={0.6} strokeDasharray="2 3" />
                    <AnimatedCircle cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none" strokeWidth={STROKE} strokeLinecap="round" stroke={theme.foreground} strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`} animatedProps={arc} />
                </Svg>
                <View style={{ width: 8, height: 8 }}>
                    <Animated.View style={[StyleSheet.absoluteFill, muted]}>
                        <Icon name="square-pen" size={8} color={theme.mutedForeground} />
                    </Animated.View>
                    <Animated.View style={[StyleSheet.absoluteFill, sharp]}>
                        <Icon name="square-pen" size={8} color={theme.foreground} />
                    </Animated.View>
                </View>
            </View>
            {/* Both lines stay in the flow, one over the other, so the row is as wide as the longer one. */}
            <View style={{ alignItems: 'flex-start' }}>
                <Animated.View style={muted}>
                    <AppText variant="caption" tone="muted" numberOfLines={1} style={{ lineHeight: LINE }}>
                        {t('hint')}
                    </AppText>
                </Animated.View>
                <Animated.View style={[{ marginTop: -LINE }, sharp]}>
                    <AppText variant="caption" numberOfLines={1} style={{ lineHeight: LINE }}>
                        {t('release')}
                    </AppText>
                </Animated.View>
            </View>
        </View>
    )
}
