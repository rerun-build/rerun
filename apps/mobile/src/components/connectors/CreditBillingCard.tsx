import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Card } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// An app Rerun pays per call (X) says first that its calls come off the credit, and what one costs.
export function CreditBillingCard({ price }: { price: string | null }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.sheet')
    if (!price) return null
    return (
        <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                <Icon name="credit-card" size={19} color={theme.foreground} />
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="body" numberOfLines={2}>
                        {t('priceTitle')}
                    </AppText>
                    <AppText variant="footnote" tone="muted">
                        {price}
                    </AppText>
                </View>
            </View>
        </Card>
    )
}
