import { welcomeAwake, welcomeProgress, type BoardAgent, type WelcomeStage } from '@rerun/contracts'
import { Image } from 'expo-image'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, { LayoutAnimationConfig, useAnimatedStyle, useSharedValue, withDelay, withTiming } from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { EASE_OUT, FADE_IN, MOTION } from '@/theme/motion'
import { useColorSchemeName, useTheme } from '@/theme/theme'
import { brand, radius, spacing, withAlpha } from '@/theme/tokens'

import { READY_MS } from './useWelcomeStage'

// The app on Northwind, the made-up workspace of rerun.build, out of focus: the web's own pictures.
const STILLS = { light: require('../../../assets/images/welcome/phone-light.webp') as number, dark: require('../../../assets/images/welcome/phone-dark.webp') as number }
const BLUR = 10

const SHOWN = 5
const FACE = 48
const BAND_HEIGHT = 220
const CARD_WIDTH = 400
const WAKE_STEP_MS = 420
const RISE = 24

type Props = { stage: WelcomeStage; firstName: string | null; coworkers: Pick<BoardAgent, 'id'>[] }

// Over the whole app while a workspace nobody used for a while gets its machine back.
export function WelcomeBackScreen({ stage, firstName, coworkers }: Props) {
    const theme = useTheme()
    const scheme = useColorSchemeName()
    const t = useTranslations('mobileHome.welcomeBack')
    const team = coworkers.slice(0, SHOWN)
    const awake = useAwakeCount(stage, team.length)
    const heading = stage === 'ready' ? 'ready' : 'title'
    const title = firstName ? t(`${heading}Named`, { name: firstName }) : t(heading)
    const line = t(`stage.${stage}`)
    const { leaving, rising } = useWelcomeMotion(stage)

    return (
        <Animated.View accessibilityViewIsModal style={[StyleSheet.absoluteFill, { backgroundColor: theme.background, alignItems: 'center', justifyContent: 'center', padding: spacing.lg }, leaving]}>
            <Image source={STILLS[scheme]} blurRadius={BLUR} contentFit="cover" contentPosition="top" accessible={false} style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(theme.background, 0.3) }]} />
            <Animated.View style={[{ width: '100%', maxWidth: CARD_WIDTH, borderRadius: radius.xl, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, overflow: 'hidden' }, rising]}>
                <LayoutAnimationConfig skipEntering>
                    <Band color={theme.card} />
                    <View style={{ height: 136, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.lg }}>
                        <Animated.View key={title} entering={FADE_IN}>
                            <AppText variant="title" accessibilityRole="header" style={{ color: '#ffffff', textAlign: 'center' }}>
                                {title}
                            </AppText>
                        </Animated.View>
                    </View>
                    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                        {team.map(({ id }, index) => (
                            <CoworkerFace key={id} coworker={{ id, kind: 'coworker', status: 'offline' }} size={FACE} act={index < awake ? 'done' : 'asleep'} />
                        ))}
                    </View>
                    <View style={{ alignItems: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.xl }}>
                        <Animated.View key={line} entering={FADE_IN} accessibilityLiveRegion="polite">
                            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                                {line}
                            </AppText>
                        </Animated.View>
                        <Progress share={welcomeProgress(stage)} track={theme.muted} />
                    </View>
                </LayoutAnimationConfig>
            </Animated.View>
        </Animated.View>
    )
}

// Seen from its first frame: an entering animation that never starts, on a phone still opening the app,
// left it invisible over an app that no longer answered. So the card only rises, and the way out is the
// end of `ready`, before the layer under it goes.
function useWelcomeMotion(stage: WelcomeStage) {
    const offset = useSharedValue(RISE)
    const opacity = useSharedValue(1)
    useEffect(() => {
        offset.set(withTiming(0, { duration: MOTION.base, easing: EASE_OUT }))
    }, [offset])
    useEffect(() => {
        opacity.set(stage === 'ready' ? withDelay(READY_MS - MOTION.fast, withTiming(0, { duration: MOTION.fast, easing: EASE_OUT })) : 1)
    }, [stage, opacity])
    const leaving = useAnimatedStyle(() => ({ opacity: opacity.get() }))
    const rising = useAnimatedStyle(() => ({ transform: [{ translateY: offset.get() }] }))
    return { leaving, rising }
}

// The web's band at the head of the card, in the brand's colours, melting into it.
function Band({ color }: { color: string }) {
    return (
        <Svg width="100%" height={BAND_HEIGHT} style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
            <Defs>
                <LinearGradient id="welcome-band" x1="0" y1="0" x2="0" y2="1">
                    <Stop offset={0} stopColor={brand.base} />
                    <Stop offset={0.55} stopColor={brand.soft} />
                    <Stop offset={1} stopColor={color} />
                </LinearGradient>
            </Defs>
            <Rect width="100%" height={BAND_HEIGHT} fill="url(#welcome-band)" />
        </Svg>
    )
}

// Without a share there is nothing to promise: a wait for a machine, or a person on it.
function Progress({ share, track }: { share: number | null; track: string }) {
    const width = useSharedValue(share ?? 0)
    useEffect(() => {
        if (share !== null) width.set(withTiming(share, { duration: MOTION.base * 2, easing: EASE_OUT }))
    }, [share, width])
    const filled = useAnimatedStyle(() => ({ width: `${width.get() * 100}%` }))
    if (share === null) return null
    return (
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }} style={{ width: '80%', height: 4, borderRadius: 2, backgroundColor: track, overflow: 'hidden' }}>
            <Animated.View style={[{ height: 4, borderRadius: 2, backgroundColor: brand.base }, filled]} />
        </View>
    )
}

// They follow the progress one at a time, never several at once.
function useAwakeCount(stage: WelcomeStage, total: number): number {
    const target = welcomeAwake(stage, total)
    const [awake, setAwake] = useState(target)
    useEffect(() => {
        if (awake === target) return
        const timer = setTimeout(() => setAwake(count => (target > count ? count + 1 : target)), WAKE_STEP_MS)
        return () => clearTimeout(timer)
    }, [awake, target])
    return awake
}
