import { useState } from 'react'
import { ScrollView, View, useWindowDimensions } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { ChoiceCard, LegalLinks, OFFER_TEXT_SCALE, PerksCard, Price, PricesUnavailable, Team, type PlanInterval, type PlanOffers, type PurchaseStatus, type Unpriced } from '@/components/billing/bits'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GlassButton } from '@/components/ui/GlassButton'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

export type PaywallContext = 'onboarding' | 'upgrade' | 'trial-ended'

type PaywallProps = {
    context: PaywallContext
    // At the onboarding, the trial goes through the store's sheet: no close, or a close to the plan-less screen.
    closable: boolean
    offers: PlanOffers | null
    status: PurchaseStatus
    // A US storefront may also send to the web checkout.
    webCheckout: boolean
    initialPlan?: PlanInterval
    onClose: () => void
    // Touching an offer clears the failure line.
    onPlanChange?: () => void
    onModels?: () => void
    onBuy: (plan: PlanInterval) => void
    onWeb: () => void
    onRestore: () => void
    onTerms: () => void
    onPrivacy: () => void
    // The store gave no price for the plan: the offers give way to a retry.
    unpriced?: Unpriced | null
}

const COLUMN = 520
const SHORT_SCREEN = 900

export function Paywall(props: PaywallProps) {
    const { context, closable, offers, status, initialPlan = 'monthly', onClose, onPlanChange, onModels } = props
    const t = useTranslations('mobileBilling.paywall')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { height } = useWindowDimensions()
    const short = height < SHORT_SCREEN
    const [plan, setPlan] = useState<PlanInterval>(initialPlan)
    const trialDays = context === 'trial-ended' ? null : (offers?.trialDays ?? null)
    const page = theme.scheme === 'dark' ? theme.background : theme.muted
    const choose = (next: PlanInterval) => {
        setPlan(next)
        onPlanChange?.()
    }

    return (
        <View style={{ flex: 1, backgroundColor: page }}>
            <View style={{ flex: 1 }}>
                <ScrollView contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + (short ? 40 : 56), paddingHorizontal: 20, paddingBottom: spacing.xl }} showsVerticalScrollIndicator={false}>
                    <View style={{ width: '100%', maxWidth: COLUMN, alignSelf: 'center' }}>
                        <CardsBody context={context} short={short} onModels={onModels} />
                    </View>
                </ScrollView>
                <EdgeFade edge="bottom" height={24} color={page} />
            </View>
            <View style={{ paddingHorizontal: 20, paddingBottom: insets.bottom + spacing.xs, paddingTop: spacing.md, backgroundColor: page }}>
                <View style={{ width: '100%', maxWidth: COLUMN, alignSelf: 'center', gap: spacing.md }}>
                    {props.unpriced ? (
                        <>
                            <PricesUnavailable {...props.unpriced} />
                            <LegalLinks onTerms={props.onTerms} onPrivacy={props.onPrivacy} onRestore={props.onRestore} />
                        </>
                    ) : (
                        <>
                            <PlanPicker offers={offers} trialDays={trialDays} plan={plan} onPlan={choose} disabled={status === 'buying'} />
                            <Footer {...props} plan={plan} trialDays={trialDays} />
                        </>
                    )}
                </View>
            </View>
            {closable && (
                <View style={{ position: 'absolute', top: insets.top + spacing.sm, end: 20 }}>
                    <GlassButton symbol="x" label={t('close')} onPress={onClose} size={36} />
                </View>
            )}
        </View>
    )
}

function Heading({ context }: { context: PaywallContext }) {
    const t = useTranslations('mobileBilling.paywall')
    const ended = context === 'trial-ended'
    return (
        <View style={{ gap: spacing.xs, alignItems: 'center' }}>
            <AppText accessibilityRole="header" style={{ fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontFamily: fonts.semibold, textAlign: 'center' }}>
                {ended ? t('trialEnded.title') : t('title')}
            </AppText>
            {ended && (
                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                    {t('trialEnded.subtitle')}
                </AppText>
            )}
        </View>
    )
}

function CardsBody({ context, short, onModels }: { context: PaywallContext; short: boolean; onModels?: () => void }) {
    return (
        <View style={{ alignItems: 'center', gap: short ? spacing.lg : spacing.xl }}>
            <Team size={short ? 44 : 64} />
            <Heading context={context} />
            <PerksCard compact={short} onModels={onModels} />
        </View>
    )
}

function PlanPicker({ offers, trialDays, plan, onPlan, disabled }: { offers: PlanOffers | null; trialDays: number | null; plan: PlanInterval; onPlan: (plan: PlanInterval) => void; disabled: boolean }) {
    const t = useTranslations('mobileBilling.paywall.plan')
    const theme = useTheme()
    const monthlyLabel = [t('monthly'), t('popular'), trialDays ? t('trial', { days: trialDays }) : null, offers ? t('priceMonthly', { price: offers.monthly }) : null].filter(Boolean).join(', ')
    const yearlyLabel = [t('yearly'), offers ? t('save', { percent: offers.yearlySavePercent }) : null, offers?.yearlyPerMonth ? t('perMonthHint', { price: offers.yearlyPerMonth }) : null, offers ? t('priceYearly', { price: offers.yearly }) : null].filter(Boolean).join(', ')
    return (
        <Animated.View layout={layoutTransition} accessibilityRole="radiogroup" style={{ gap: 10 }}>
            <ChoiceCard selected={plan === 'monthly'} disabled={disabled} onPress={() => onPlan('monthly')} label={monthlyLabel}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <View style={{ flex: 1, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <AppText maxFontSizeMultiplier={OFFER_TEXT_SCALE} style={{ fontSize: 17, lineHeight: 22, fontFamily: fonts.medium }}>
                                {t('monthly')}
                            </AppText>
                            <Badge label={t('popular')} tone="brand" size="xs" />
                        </View>
                        {trialDays ? (
                            <AppText variant="footnote" medium maxFontSizeMultiplier={OFFER_TEXT_SCALE} style={{ color: theme.brandText }}>
                                {t('trial', { days: trialDays })}
                            </AppText>
                        ) : null}
                    </View>
                    <Price value={offers?.monthly ?? null} unit={t('perMonth')} />
                </View>
            </ChoiceCard>
            <ChoiceCard selected={plan === 'yearly'} disabled={disabled} onPress={() => onPlan('yearly')} label={yearlyLabel}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                    <View style={{ flex: 1, gap: 2 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                            <AppText maxFontSizeMultiplier={OFFER_TEXT_SCALE} style={{ fontSize: 17, lineHeight: 22, fontFamily: fonts.medium }}>
                                {t('yearly')}
                            </AppText>
                            {offers && <Badge label={t('save', { percent: offers.yearlySavePercent })} tone="green" size="xs" />}
                        </View>
                        {offers?.yearlyPerMonth && (
                            <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={OFFER_TEXT_SCALE}>
                                {t('perMonthHint', { price: offers.yearlyPerMonth })}
                            </AppText>
                        )}
                    </View>
                    <Price value={offers?.yearly ?? null} unit={t('perYear')} />
                </View>
            </ChoiceCard>
        </Animated.View>
    )
}

function Footer({ offers, status, webCheckout, plan, trialDays, onBuy, onWeb, onRestore, onTerms, onPrivacy }: PaywallProps & { plan: PlanInterval; trialDays: number | null }) {
    const t = useTranslations('mobileBilling.paywall')
    const trial = trialDays && plan === 'monthly' ? trialDays : null
    const price = offers ? (plan === 'monthly' ? offers.monthly : offers.yearly) : null
    const line = status === 'failed' ? t('failed') : status === 'unapplied' ? t('unapplied') : !price ? ' ' : trial ? t('renew.afterTrial', { days: trial, price }) : plan === 'monthly' ? t('renew.monthly') : t('renew.yearly')
    return (
        <>
            <Animated.View key={line} entering={FADE_IN}>
                <AppText variant="footnote" tone={status === 'failed' || status === 'unapplied' ? 'destructive' : 'muted'} style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                    {line}
                </AppText>
            </Animated.View>
            <Button label={trial ? t('cta.startTrial') : t('cta.subscribe')} size="lg" onPress={() => onBuy(plan)} loading={status === 'buying'} disabled={!offers || status === 'buying'} />
            {webCheckout && <Button label={t('web')} variant="outline" size="md" symbol="arrow-up-right" onPress={onWeb} disabled={status === 'buying'} />}
            <LegalLinks onTerms={onTerms} onPrivacy={onPrivacy} onRestore={onRestore} />
        </>
    )
}
