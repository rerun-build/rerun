import type { ComponentRef, Ref } from 'react'
import { TextInput, View } from 'react-native'

import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

type SearchFieldProps = { value: string; onChangeText: (text: string) => void; placeholder: string; autoFocus?: boolean; ref?: Ref<ComponentRef<typeof TextInput>> }

// The pill a list is searched from, next to the back button of its page.
export function SearchField({ value, onChangeText, placeholder, autoFocus, ref }: SearchFieldProps) {
    const theme = useTheme()
    return (
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 44, paddingHorizontal: spacing.md, borderRadius: radius.pill, backgroundColor: theme.muted }}>
            <Icon name="search" size={15} color={theme.mutedForeground} />
            <TextInput ref={ref} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={theme.mutedForeground} autoFocus={autoFocus} autoCorrect={false} autoCapitalize="none" returnKeyType="search" clearButtonMode="while-editing" style={{ flex: 1, fontFamily: fonts.regular, fontSize: 16, color: theme.foreground }} />
        </View>
    )
}
