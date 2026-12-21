import type { StoreProvider } from '@rerun/contracts'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { Team, usePlanTerm, type PlanDates, type PlanInterval } from '@/components/billing/bits'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

type AlreadyProProps = { interval: PlanInterval | null; dates: PlanDates; otherStore: StoreProvider | null; onManage: (() => void) | null; onWeb: (() => void) | null; onClose: () => void }

// The paywall of a workspace already on Pro. Bought on this phone's store, it is managed there. Paid
// on the web or through the other store, the app says where it is managed and offers nothing (App
// Store guideline 3.1.1), but the web's own page in the United States.
export function AlreadyPro({ interval, dates, otherStore, onManage, onWeb, onClose }: AlreadyProProps) {
    const t = useTranslations('mobileBilling.paywall.pro')
    const tPlan = useTranslations('mobileBilling.subscription')
    const tClose = useTranslations('mobileBilling.paywall')
    const theme = useTheme()
    const term = usePlanTerm()
    const insets = useSafeAreaInsets()
    const line = [interval ? tPlan(interval) : null, term(dates)].filter(Boolean).join(' · ')
    return (
        <View style={{ flex: 1, backgroundColor: theme.scheme === 'dark' ? theme.background : theme.muted, paddingTop: insets.top + spacing.xxl, paddingBottom: insets.bottom + spacing.lg, paddingHorizontal: 20 }}>
            <Animated.View entering={FADE_IN} style={{ flex: 1, width: '100%', maxWidth: 520, alignSelf: 'center', alignItems: 'center', justifyContent: 'center', gap: spacing.xl }}>
                <Team size={64} />
                <AppText accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontFamily: fonts.semibold, textAlign: 'center' }}>
                    {t('title')}
                </AppText>
                <View style={{ alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg, borderRadius: 20, borderCurve: 'continuous', backgroundColor: theme.card }}>
                    <GlassStatus size="sm" />
                    <View style={{ flex: 1, gap: 2 }}>
                        <AppText variant="headline">{tPlan('pro')}</AppText>
                        {line ? (
                            <AppText variant="footnote" tone="muted">
                                {line}
                            </AppText>
                        ) : null}
                    </View>
                </View>
                {!onManage && (
                    <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                        {otherStore ? t('otherStore', { store: otherStore }) : t('web')}
                    </AppText>
                )}
            </Animated.View>
            <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center', gap: spacing.md }}>
                {onManage && <Button label={t('manage')} variant="outline" size="lg" onPress={onManage} />}
                {onWeb && <Button label={tPlan('web')} variant="outline" size="lg" symbol="arrow-up-right" onPress={onWeb} />}
            </View>
            <View style={{ position: 'absolute', top: insets.top + spacing.sm, end: 20 }}>
                <GlassButton symbol="x" label={tClose('close')} onPress={onClose} size={36} />
            </View>
        </View>
    )
}
