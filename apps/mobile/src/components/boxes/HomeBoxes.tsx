import { formatNumber } from '@rerun/i18n/format'
import { useCallback, useEffect, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeOut, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import type { HomeBoxSection, HomeCoworker } from '@/components/home/board'
import type { useBootFill } from '@/components/home/BootFill'
import { HOME_GUTTER, ROW_LINE } from '@/components/home/CoworkerRow'
import { useWorkspaceDeviceList, workspaceDeviceList } from '@/components/home/workspace-device-list'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { READING_SIGN } from '@/lib/reading-direction'
import { EASE_OUT, layoutTransition as layout, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// The Boxes folded on this phone stay folded from one launch to the next, per workspace, as the web
// keeps them per browser.
const foldedBoxes = workspaceDeviceList('folded-boxes')

export function useFoldedBoxes(): [string[], (boxId: string) => void] {
    const [folded, update] = useWorkspaceDeviceList(foldedBoxes)
    const toggle = useCallback((boxId: string) => update(current => (current.includes(boxId) ? current.filter(entry => entry !== boxId) : [...current, boxId])), [update])
    return [folded, toggle]
}

type HomeBoxesProps = {
    sections: HomeBoxSection[]
    fill: Pick<ReturnType<typeof useBootFill>, 'playing' | 'rowEntering'>
    collapsed: readonly string[]
    onToggle: (boxId: string) => void
    row: (coworker: HomeCoworker) => ReactNode
    onOpen: (boxId: string) => void
}

// The Home's list, one section per Box: the label opens the Box, with how many coworkers it holds
// beside it; the chevron at the end folds it, and a folded Box says how many of them wait for you.
export function HomeBoxes({ sections, fill, collapsed, onToggle, row, onOpen }: HomeBoxesProps) {
    const t = useTranslations('mobileHome.boxes')
    return (
        <View>
            {sections.map((section, index) => {
                const folded = collapsed.includes(section.box.id)
                return (
                    <Animated.View key={`box:${section.box.id}`} layout={layout} entering={fill.playing ? fill.rowEntering(index + 1) : undefined}>
                        <BoxHeader section={section} collapsed={folded} onToggle={() => onToggle(section.box.id)} onOpen={() => onOpen(section.box.id)} />
                        {!folded && section.members.length === 0 && (
                            <AppText variant="callout" tone="muted" style={{ paddingHorizontal: HOME_GUTTER, paddingVertical: spacing.sm }}>
                                {t('empty')}
                            </AppText>
                        )}
                        {!folded &&
                            section.members.map(coworker => (
                                <Animated.View key={coworker.id} layout={layout} entering={fill.playing ? undefined : FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
                                    {row(coworker)}
                                </Animated.View>
                            ))}
                    </Animated.View>
                )
            })}
        </View>
    )
}

function BoxHeader({ section, collapsed, onToggle, onOpen }: { section: HomeBoxSection; collapsed: boolean; onToggle: () => void; onOpen: () => void }) {
    const theme = useTheme()
    const tHome = useTranslations('mobileHome')
    const locale = useLocale()
    const waiting = collapsed && section.waiting > 0
    const turn = useSharedValue(collapsed ? 1 : 0)
    useEffect(() => {
        turn.value = withTiming(collapsed ? 1 : 0, { duration: MOTION.base, easing: EASE_OUT })
    }, [collapsed, turn])
    const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * -90 * READING_SIGN}deg` }] }))
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: HOME_GUTTER, paddingEnd: HOME_GUTTER - spacing.sm, paddingTop: spacing.md }}>
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={section.label} hitSlop={6} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: spacing.xs, paddingVertical: spacing.sm, opacity: pressed ? 0.6 : 1 })}>
                    <AppText variant="callout" medium numberOfLines={1} maxFontSizeMultiplier={1.4} style={[ROW_LINE, { flexShrink: 1 }]}>
                        {section.label}
                    </AppText>
                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                        {formatNumber(section.held, locale)}
                    </AppText>
                </Pressable>
            </View>
            <Pressable
                onPress={onToggle}
                accessibilityRole="button"
                accessibilityState={{ expanded: !collapsed }}
                accessibilityLabel={tHome('section.label', { label: section.label, count: section.held })}
                accessibilityValue={waiting ? { text: tHome('boxes.waiting', { count: section.waiting }) } : undefined}
                hitSlop={6}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: 36, paddingHorizontal: spacing.sm, opacity: pressed ? 0.5 : 1 })}
            >
                {waiting && (
                    <Animated.View entering={FadeIn.duration(MOTION.fast)} exiting={FadeOut.duration(MOTION.fast)} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.attention }} />
                        <AppText variant="footnote" medium maxFontSizeMultiplier={1.4} style={{ color: theme.attention, fontVariant: ['tabular-nums'] }}>
                            {formatNumber(section.waiting, locale)}
                        </AppText>
                    </Animated.View>
                )}
                <Animated.View style={chevron}>
                    <Icon name="chevron-down" size={14} color={theme.mutedForeground} />
                </Animated.View>
            </Pressable>
        </View>
    )
}
