import { DAY_MS } from '@rerun/contracts'
import { router } from 'expo-router'
import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { FADE_IN } from '@/theme/motion'
import { sellsHere } from '@/store/offers'
import { useStoreBilling } from '@/store/useStoreBilling'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

// The days of trial left, the last one counted as one until it ends.
export function trialDaysLeft(trialEndsAt: string, now = Date.now()): number {
    return Math.max(1, Math.ceil((new Date(trialEndsAt).getTime() - now) / DAY_MS))
}

// Above the machine's banner of the Home while the workspace is on trial, to an admin where the store
// sells: the days left, and the whole line opens the paywall. A trial already taken in a store sells no
// plan any more (its offer is `none`), so the line shows on the trial alone; the paywall then says the
// plan is there and opens the store's page of it. Gone once the trial turns into the plan.
export function TrialNotice() {
    const { billing } = useStoreBilling()
    if (!sellsHere(billing) || billing.plan.status !== 'trialing' || !billing.plan.trialEndsAt) return null
    return <TrialNoticeView days={trialDaysLeft(billing.plan.trialEndsAt)} onPress={() => router.push({ pathname: '/paywall', params: { context: 'upgrade' } })} />
}

export function TrialNoticeView({ days, onPress }: { days: number; onPress: () => void }) {
    const t = useTranslations('mobileBilling.trialNotice')
    const theme = useTheme()
    return (
        <Animated.View entering={FADE_IN}>
            <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48, marginHorizontal: spacing.lg, marginBottom: spacing.md, paddingHorizontal: spacing.lg, borderRadius: 18, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, opacity: pressed ? 0.7 : 1 })}>
                <Icon name="clock" size={17} color={theme.mutedForeground} />
                <View style={{ flex: 1 }}>
                    <AppText variant="callout" tone="muted" numberOfLines={1}>
                        {t('line', { days })}
                    </AppText>
                </View>
                <AppText variant="callout" style={{ color: theme.brandText, fontFamily: fonts.medium }}>
                    {t('cta')}
                </AppText>
            </Pressable>
        </Animated.View>
    )
}
