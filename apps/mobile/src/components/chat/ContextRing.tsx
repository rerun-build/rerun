import { contextTone, contextWindowOf, type ContextStats, type ContextTone } from '@rerun/contracts'
import { router } from 'expo-router'
import { Pressable } from 'react-native'
import Svg, { G } from 'react-native-svg'
import { useTranslations } from 'use-intl'

import { Arc, RING_CENTER, RING_SIZE } from '@/components/chat/UsageRing'
import { CONTROL } from '@/components/chat/ComposerControls'
import { useTheme } from '@/theme/theme'

// What the context sheet shows, carried in its route's params.
export type ContextFigures = { used: number; max: number; input: number; cached: number; reasoning: number; output: number; conversation: number | null }

const FIGURE_KEYS = ['used', 'max', 'input', 'cached', 'reasoning', 'output', 'conversation'] as const

export function contextFiguresOf(stats: ContextStats, conversationTokens: number | null): ContextFigures | null {
    const max = contextWindowOf(stats)
    if (!max || stats.used <= 0) return null
    const { usage } = stats
    return { used: stats.used, max, input: usage.inputTokens ?? 0, cached: usage.cachedInputTokens ?? 0, reasoning: usage.reasoningTokens ?? 0, output: usage.outputTokens ?? 0, conversation: conversationTokens }
}

export function readContextFigures(params: Partial<Record<(typeof FIGURE_KEYS)[number], string>>): ContextFigures | null {
    const number = (value: string | undefined) => (value ? Number(value) : NaN)
    const used = number(params.used)
    const max = number(params.max)
    if (!(used > 0) || !(max > 0)) return null
    const counted = (value: string | undefined) => (Number.isFinite(number(value)) ? number(value) : 0)
    const conversation = number(params.conversation)
    return { used, max, input: counted(params.input), cached: counted(params.cached), reasoning: counted(params.reasoning), output: counted(params.output), conversation: Number.isFinite(conversation) ? conversation : null }
}

export function useContextColor(tone: ContextTone): string {
    const theme = useTheme()
    if (tone === 'destructive') return theme.destructive
    return tone === 'warning' ? theme.warning : theme.mutedForeground
}

// The web's context gauge: how full the model's window is, in the composer next to the model.
export function ContextRing({ figures }: { figures: ContextFigures }) {
    const t = useTranslations('mobileChat.context')
    const ratio = figures.used / figures.max
    const percent = Math.round(ratio * 100)
    const color = useContextColor(contextTone(ratio))
    const open = () => router.push({ pathname: '/context', params: Object.fromEntries(FIGURE_KEYS.map(key => [key, String(figures[key] ?? '')])) })
    return (
        <Pressable onPress={open} accessibilityRole="button" accessibilityLabel={t('usedLabel', { percent })} hitSlop={6} testID="composer-context" style={({ pressed }) => ({ width: CONTROL, height: CONTROL, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <Svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}>
                <G transform={`rotate(-90 ${RING_CENTER} ${RING_CENTER})`}>
                    <Arc radius={8.5} stroke={2} percent={percent} color={color} />
                </G>
            </Svg>
        </Pressable>
    )
}
