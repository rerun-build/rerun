import { Pressable } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'

// The name, renamed by a touch: the pencil says it can be.
export function RenamableName({ name, canRename, onRename }: { name: string; canRename: boolean; onRename: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.details')
    const title = (
        <AppText variant="title" numberOfLines={2} style={{ textAlign: 'center', flexShrink: 1 }}>
            {name}
        </AppText>
    )
    if (!canRename) return title
    return (
        <Pressable onPress={onRename} accessibilityRole="button" accessibilityLabel={name} accessibilityHint={t('renameTitle')} hitSlop={8} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', opacity: pressed ? 0.5 : 1 })}>
            {title}
            <Icon name="pencil" size={14} color={theme.mutedForeground} />
        </Pressable>
    )
}
