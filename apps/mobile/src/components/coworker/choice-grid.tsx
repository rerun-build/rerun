import type { ReactNode } from 'react'
import { TextInput, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { Cell, Cells } from '@/components/coworker/look-cells'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

// A grid of choices with its search, shared by the stickers of the appearance sheet and the emojis of a
// reaction.
export type GridItem = { key: string; label: string; selected: boolean; onPress: () => void; content: (size: number) => ReactNode }

export function ChoiceGrid({ items, columns, disabled }: { items: GridItem[]; columns: number; disabled?: boolean }) {
    return (
        <Cells
            items={items}
            columns={columns}
            cellOf={(item, size) => (
                <Cell key={item.key} testID={`sticker-${item.key}`} size={size} label={item.label} selected={item.selected} disabled={disabled} onPress={item.onPress}>
                    {item.content(size)}
                </Cell>
            )}
        />
    )
}

export function ChoiceSearch({ value, onChange, placeholder }: { value: string; onChange: (text: string) => void; placeholder: string }) {
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 40, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: theme.muted }}>
            <Icon name="search" size={15} color={theme.mutedForeground} />
            <TextInput testID="sticker-search" value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={theme.mutedForeground} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" style={{ flex: 1, fontFamily: fonts.regular, fontSize: 16, color: theme.foreground }} />
        </View>
    )
}

export function NoChoice({ query }: { query: string }) {
    const t = useTranslations('mobileCoworker.look')
    return (
        <AppText variant="footnote" tone="muted" style={{ textAlign: 'center', paddingVertical: spacing.lg }}>
            {t('stickerNothing', { query })}
        </AppText>
    )
}
