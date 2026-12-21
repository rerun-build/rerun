import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { useUpgrade } from '@/store/useStoreBilling'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { RISE_IN, SINK_OUT } from './ScrollToEndButton'

// A coworker the plan has no free slot for stays off and says so over the composer. Where the store
// sells the plan, a button opens the paywall; elsewhere the plan changes on the web.
export function PausedCoworkerNotice({ name }: { name: string }) {
    const t = useTranslations('mobileChat.paused')
    const tBilling = useTranslations('mobileBilling.paused')
    const theme = useTheme()
    const upgrade = useUpgrade()
    return (
        <Animated.View entering={RISE_IN} exiting={SINK_OUT} style={{ paddingHorizontal: spacing.md }}>
            <View accessible={!upgrade} accessibilityRole="summary" style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
                    <Icon name="pause-fill" size={15} color={theme.mutedForeground} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="callout" medium>
                        {t('title', { name })}
                    </AppText>
                    <AppText variant="footnote" tone="muted">
                        {upgrade ? tBilling('body') : t('body')}
                    </AppText>
                    {upgrade && (
                        <View style={{ alignSelf: 'flex-start', marginTop: spacing.sm }}>
                            <PillButton label={tBilling('cta')} onPress={upgrade} />
                        </View>
                    )}
                </View>
            </View>
        </Animated.View>
    )
}
