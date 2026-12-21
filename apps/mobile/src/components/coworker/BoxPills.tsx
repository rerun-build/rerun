import type { Box } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// Every Box the caller manages, one pill each, the one picked filled: one tap, no menu.
export function BoxPills({ boxes, value, onChange, disabled }: { boxes: Box[]; value: string | null; onChange: (id: string) => void; disabled: boolean }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.create')
    const tHome = useTranslations('mobileHome')
    return (
        <View style={{ gap: spacing.sm }}>
            <AppText variant="footnote" tone="muted" medium>
                {t('boxLabel')}
            </AppText>
            <View accessibilityRole="radiogroup" accessibilityLabel={t('boxLabel')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {boxes.map(box => {
                    const selected = box.id === value
                    const label = box.name || tHome('untitledBox')
                    const ink = selected ? theme.primaryForeground : theme.foreground
                    return (
                        <Pressable key={box.id} accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: selected, disabled }} disabled={disabled} onPress={() => onChange(box.id)} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%', height: 40, paddingStart: spacing.md, paddingEnd: spacing.lg, borderRadius: radius.pill, borderWidth: 1, borderColor: selected ? 'transparent' : theme.border, backgroundColor: selected ? theme.primary : theme.card, opacity: pressed ? 0.7 : 1 })}>
                            <Icon name={selected ? 'check' : 'square-dashed'} size={15} bold={selected} color={selected ? ink : theme.mutedForeground} />
                            <AppText variant="callout" medium numberOfLines={1} style={{ color: ink, flexShrink: 1 }}>
                                {label}
                            </AppText>
                        </Pressable>
                    )
                })}
            </View>
        </View>
    )
}
