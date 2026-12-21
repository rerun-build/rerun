import type { ReactNode } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { LegalLinks, PricesUnavailable, Team, type PlanOffers, type Unpriced } from '@/components/billing/bits'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// The plan-less workspace, once the app sells: the same trial, one tap away, or the plan alone once the
// trial is spent (`offers.trialDays` null). Where the paywall's close leads. With a `header`, it is the
// whole screen and clears the status bar itself; without, it sits in the onboarding's frame.
export function NoPlanOffer({ offers, unpriced, onStart, onRestore, onTerms, onPrivacy, header }: { offers: PlanOffers | null; unpriced?: Unpriced | null; onStart: () => void; onRestore: () => void; onTerms: () => void; onPrivacy: () => void; header?: ReactNode }) {
    const t = useTranslations('mobileBilling.noPlan')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    return (
        <View style={{ flex: 1, backgroundColor: theme.background, paddingTop: header ? insets.top + spacing.xs : 0, paddingBottom: insets.bottom + spacing.sm }}>
            {header}
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.lg, paddingHorizontal: spacing.xl }}>
                <Team size={64} />
                <View style={{ alignItems: 'center', gap: spacing.xs }}>
                    <AppText variant="title" style={{ textAlign: 'center' }}>
                        {t('title')}
                    </AppText>
                    {offers ? (
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {offers.trialDays ? t('body', { days: offers.trialDays, price: offers.monthly }) : t('bodyNoTrial', { price: offers.monthly })}
                        </AppText>
                    ) : unpriced ? null : (
                        <Skeleton style={{ width: 200, height: 16, borderRadius: 6 }} />
                    )}
                </View>
                <View style={{ alignSelf: 'stretch', maxWidth: 360, width: '100%', marginHorizontal: 'auto' }}>
                    {unpriced && !offers ? <PricesUnavailable {...unpriced} /> : <Button label={offers && !offers.trialDays ? t('upgrade') : t('cta')} size="lg" onPress={onStart} disabled={!offers} />}
                </View>
            </View>
            <LegalLinks onTerms={onTerms} onPrivacy={onPrivacy} onRestore={onRestore} />
        </View>
    )
}
