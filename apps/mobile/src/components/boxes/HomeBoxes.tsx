import { useCallback, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import type { HomeBoxSection, HomeCoworker } from '@/components/home/board'
import type { useBootFill } from '@/components/home/BootFill'
import { HOME_GUTTER, ROW_LINE } from '@/components/home/CoworkerRow'
import { useWorkspaceDeviceList, workspaceDeviceList } from '@/components/home/workspace-device-list'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { layoutTransition as layout } from '@/theme/motion'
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

// The Home's list, one section per Box: the label opens the Box, the chevron folds it, and a folded
// Box shows how many coworkers it holds where the chevron was.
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
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: HOME_GUTTER, paddingEnd: HOME_GUTTER - spacing.sm, paddingTop: spacing.md }}>
            <View style={{ flex: 1, flexDirection: 'row' }}>
                <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={section.label} hitSlop={6} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: spacing.xs, paddingVertical: spacing.sm, opacity: pressed ? 0.6 : 1 })}>
                    <AppText variant="callout" medium numberOfLines={1} maxFontSizeMultiplier={1.4} style={[ROW_LINE, { flexShrink: 1 }]}>
                        {section.label}
                    </AppText>
                    <Icon name="chevron-right" size={14} color={theme.mutedForeground} />
                </Pressable>
            </View>
            <Pressable onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: !collapsed }} accessibilityLabel={tHome('section.label', { label: section.label, count: section.held })} hitSlop={6} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, height: 36, paddingHorizontal: spacing.sm, opacity: pressed ? 0.5 : 1 })}>
                {collapsed ? (
                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4}>
                        {section.held}
                    </AppText>
                ) : (
                    <Icon name="chevron-down" size={14} color={theme.mutedForeground} />
                )}
            </Pressable>
        </View>
    )
}
