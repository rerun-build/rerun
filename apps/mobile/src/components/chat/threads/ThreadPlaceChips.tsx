import { useState } from 'react'
import { Pressable, ScrollView, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { BorderBeam } from '@/components/ui/BorderBeam'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

export type PlaceChip = { key: string; label: string; count: number | null; attention?: boolean; failed?: boolean }

const CHIP_HEIGHT = 32
const FADE = 28

// The places of the Threads sheet, side by side: the row scrolls, and the edge still hiding a place fades.
export function ThreadPlaceChips({ chips, value, onChange, label }: { chips: PlaceChip[]; value: string | null; onChange: (key: string) => void; label: string }) {
    const theme = useTheme()
    const [scroll, setScroll] = useState({ offset: 0, shown: 0, content: 0 })
    const hidesStart = scroll.offset > 1
    const hidesEnd = scroll.offset + scroll.shown < scroll.content - 1
    return (
        <View accessibilityRole="tablist" accessibilityLabel={label}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} onScroll={({ nativeEvent }) => setScroll(current => ({ ...current, offset: nativeEvent.contentOffset.x }))} onLayout={({ nativeEvent }) => setScroll(current => ({ ...current, shown: nativeEvent.layout.width }))} onContentSizeChange={content => setScroll(current => ({ ...current, content }))} scrollEventThrottle={32} contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg }}>
                {chips.map(chip => {
                    const selected = chip.key === value
                    const surface = selected ? theme.foreground : theme.muted
                    return (
                        <Pressable
                            key={chip.key}
                            onPress={() => onChange(chip.key)}
                            accessibilityRole="tab"
                            accessibilityState={{ selected }}
                            accessibilityLabel={chip.count === null ? chip.label : `${chip.label}, ${chip.count}`}
                            style={{ height: CHIP_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: spacing.md, borderRadius: radius.pill, borderWidth: 1, borderColor: 'transparent', backgroundColor: chip.attention ? undefined : surface }}
                        >
                            {chip.attention && <BorderBeam tone="orange" radius={CHIP_HEIGHT / 2} surface={surface} />}
                            <AppText variant="footnote" medium numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ color: selected ? theme.background : theme.foreground, maxWidth: 180 }}>
                                {chip.label}
                            </AppText>
                            {chip.failed && <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.destructive }} />}
                            {chip.count !== null && (
                                <AppText variant="footnote" maxFontSizeMultiplier={1.3} style={{ color: selected ? theme.background : theme.mutedForeground, opacity: 0.7, fontVariant: ['tabular-nums'] }}>
                                    {chip.count}
                                </AppText>
                            )}
                        </Pressable>
                    )
                })}
            </ScrollView>
            {hidesStart && <EdgeFade edge="left" height={FADE} />}
            {hidesEnd && <EdgeFade edge="right" height={FADE} />}
        </View>
    )
}
