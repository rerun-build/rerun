import type { CoworkerState } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useEffect, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { hashUnit } from '@/components/buddy/look'
import { AppText } from '@/components/ui/AppText'
import { useTheme } from '@/theme/theme'
import { withAlpha } from '@/theme/tokens'

const MAX_COUNT = 99
const PULSE_MS = 1400

// Where a coworker stands, at the start of the line under its name, as in the web's list: a tinted
// label for a question, an error, a run or results nobody opened; nothing at rest, asleep or paused.
export function StateChip({ state, count, agentId }: { state: CoworkerState; count: number; agentId: string }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome')
    const tLine = useTranslations('mobileHome.line')
    const locale = useLocale()

    const chip = (color: string, fill: string, content: ReactNode) => (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 20, paddingHorizontal: 7, borderRadius: 6, backgroundColor: fill }}>
            {typeof content === 'string' ? <ChipText color={color}>{content}</ChipText> : content}
        </View>
    )

    if (state === 'waiting') return chip(theme.attention, withAlpha(theme.attention, 0.12), t('state.waiting'))
    if (state === 'error') return chip(theme.destructive, withAlpha(theme.destructive, 0.1), t('state.error'))
    if (state === 'working')
        return chip(
            theme.success,
            withAlpha(theme.success, 0.1),
            <>
                <LiveDot color={theme.success} phase={hashUnit(agentId, 3)} />
                <ChipText color={theme.success}>{tLine('working')}</ChipText>
            </>
        )
    if (state === 'done') {
        const shown = count > MAX_COUNT ? `${formatNumber(MAX_COUNT, locale)}+` : formatNumber(count, locale)
        return chip(
            theme.foreground,
            withAlpha(theme.foreground, 0.07),
            <ChipText color={theme.foreground}>
                {t.rich('state.doneCount', {
                    count: shown,
                    number: chunks => <Text style={{ color: theme.mutedForeground }}>{chunks}</Text>,
                })}
            </ChipText>
        )
    }
    return null
}

function ChipText({ color, children }: { color: string; children: ReactNode }) {
    return (
        <AppText medium numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ fontSize: 13, lineHeight: 16, color, fontVariant: ['tabular-nums'] }}>
            {children}
        </AppText>
    )
}

// A dot that breathes while its coworker works, each one on a beat of its own.
function LiveDot({ color, phase }: { color: string; phase: number }) {
    const reducedMotion = useReducedMotion()
    const opacity = useSharedValue(1)
    useEffect(() => {
        if (reducedMotion) return
        opacity.value = withDelay(phase * PULSE_MS, withRepeat(withTiming(0.35, { duration: PULSE_MS / 2, easing: Easing.inOut(Easing.ease) }), -1, true))
        return () => cancelAnimation(opacity)
    }, [reducedMotion, phase, opacity])
    const style = useAnimatedStyle(() => ({ opacity: opacity.value }))
    return <Animated.View style={[{ width: 6, height: 6, borderRadius: 3, backgroundColor: color }, style]} />
}

// What the chip says, for a screen reader.
export function useStateLabel(state: CoworkerState, count: number): string | undefined {
    const t = useTranslations('mobileHome')
    if (state === 'waiting') return t('state.waiting')
    if (state === 'error') return t('state.error')
    if (state === 'working') return t('line.working')
    if (state === 'done') return t('state.doneLabel', { count })
    return undefined
}
