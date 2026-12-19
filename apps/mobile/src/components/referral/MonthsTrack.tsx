import { useEffect } from 'react'
import { View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { useTheme } from '@/theme/theme'
import { EASE_OUT, MOTION } from '@/theme/motion'
import { brand } from '@/theme/tokens'

const BAR = 6
const DOT = 16

// The months earned on the 1 · 3 · 6 · 12 track: a bar that fills, a dot reached at each milestone.
export function MonthsTrack({ earned, cap, milestones }: { earned: number; cap: number; milestones: number[] }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome.referral')
    const fill = useSharedValue(0)
    useEffect(() => {
        fill.value = withTiming(Math.min(1, earned / cap), { duration: MOTION.base * 2, easing: EASE_OUT })
    }, [earned, cap, fill])
    const filled = useAnimatedStyle(() => ({ width: `${fill.value * 100}%` }))

    return (
        <View accessible accessibilityLabel={t('monthsLabel', { earned, cap })} style={{ paddingTop: (DOT - BAR) / 2, paddingBottom: 22, marginHorizontal: DOT / 2 }}>
            <View style={{ height: BAR, borderRadius: BAR / 2, backgroundColor: theme.muted, overflow: 'hidden' }}>
                <Animated.View style={[{ height: BAR, borderRadius: BAR / 2, backgroundColor: theme.scheme === 'dark' ? brand.soft : brand.base }, filled]} />
            </View>
            {milestones.map(step => {
                const left = `${(step / cap) * 100}%` as const
                return (
                    <View key={step} style={{ position: 'absolute', top: 0, left, marginLeft: -DOT / 2, alignItems: 'center', width: DOT }}>
                        <View style={{ width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: theme.card, alignItems: 'center', justifyContent: 'center' }}>
                            {earned >= step ? <GlassStatus size="sm" /> : <View style={{ width: DOT - 4, height: DOT - 4, borderRadius: DOT / 2, backgroundColor: theme.muted }} />}
                        </View>
                        <AppText variant="caption" tone="muted" style={{ marginTop: 2 }}>
                            {step}
                        </AppText>
                    </View>
                )
            })}
        </View>
    )
}
