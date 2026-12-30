import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { TONES } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { Notice } from './bits'

// The web's AntigravityRiskAlert, word for word.
export function AntigravityRisk({ onUseKey }: { onUseKey?: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileProviders.antigravity.risk')
    return (
        <Notice tone="yellow">
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
                <View style={{ paddingTop: 2 }}>
                    <Icon name="triangle-alert" size={16} color={TONES.yellow[theme.scheme]} />
                </View>
                <View style={{ flex: 1, minWidth: 0, gap: spacing.xs }}>
                    <AppText variant="callout" medium>
                        {t('title')}
                    </AppText>
                    <AppText variant="footnote" tone="muted">
                        {t('description')}
                    </AppText>
                    {onUseKey && (
                        <View style={{ alignSelf: 'flex-start', paddingTop: spacing.xs }}>
                            <Button label={t('useKey')} size="sm" variant="outline" onPress={onUseKey} />
                        </View>
                    )}
                </View>
            </View>
        </Notice>
    )
}
