import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// Connected, with nothing in it yet: the Vault, or a coworker without an app.
export function EmptyConnected({ title, body, onBrowse }: { title: string; body: string; onBrowse: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.connected')
    return (
        <View style={{ alignItems: 'center', gap: spacing.md, paddingTop: 48, paddingHorizontal: spacing.lg }}>
            <View style={{ width: 64, height: 64, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.card }}>
                <Icon name="lock-keyhole" size={28} color={theme.foreground} />
            </View>
            <AppText variant="title" style={{ textAlign: 'center' }}>
                {title}
            </AppText>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {body}
            </AppText>
            <View style={{ marginTop: spacing.sm, minWidth: 200 }}>
                <PillButton label={t('browse')} onPress={onBrowse} />
            </View>
        </View>
    )
}
