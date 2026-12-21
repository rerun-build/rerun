import type { StoreBilling } from '@rerun/contracts'
import { formatDate, formatNumber } from '@rerun/i18n/format'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { ForemanOrb } from '@/components/orb/ForemanOrb'
import { AppText } from '@/components/ui/AppText'
import { BorderBeam } from '@/components/ui/BorderBeam'
import { Button } from '@/components/ui/Button'
import { Icon, type IconName } from '@/components/ui/Icon'
import { IconTile } from '@/components/ui/IconTile'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { Skeleton } from '@/components/ui/Skeleton'
import * as Haptics from '@/lib/haptics'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing, withAlpha } from '@/theme/tokens'

export type PlanInterval = 'monthly' | 'yearly'

// The plan as the store sells it on this phone: every price is the store's `displayPrice`, in the
// account's currency. `yearlyPerMonth` is null when the store gives no amount to divide. `trialDays`
// is null once the account has used its introductory offer.
export type PlanOffers = {
    monthly: string
    yearly: string
    yearlyPerMonth: string | null
    yearlySavePercent: number
    trialDays: number | null
}

// The offers keep their layout under the largest text sizes: past this, the footer would push them off.
export const OFFER_TEXT_SCALE = 1.3

// `failed`: the store took nothing. `unapplied`: the store took the payment, the hub has not applied it.
export type PurchaseStatus = 'idle' | 'buying' | 'failed' | 'unapplied'

const APPS_COUNT = 3000

const PERKS: { key: 'subscriptions' | 'coworkers' | 'team' | 'runs' | 'models' | 'apps'; icon: IconName }[] = [
    { key: 'subscriptions', icon: 'connect' },
    { key: 'coworkers', icon: 'cpu' },
    { key: 'team', icon: 'users' },
    { key: 'runs', icon: 'clock' },
    { key: 'models', icon: 'brain' },
    { key: 'apps', icon: 'puzzle' },
]

export function Team({ size = 64 }: { size?: number }) {
    const side = Math.round(size * 0.78)
    return (
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' }}>
            <AgentBuddy agentId="paywall-left" size={side} facing="right" style={{ marginEnd: -side * 0.18 }} />
            <ForemanOrb size={size} style={{ zIndex: 1 }} />
            <AgentBuddy agentId="paywall-right" size={side} style={{ marginStart: -side * 0.18 }} />
        </View>
    )
}

function ProviderTrio() {
    const theme = useTheme()
    const t = useTranslations('mobileBilling.paywall.perks')
    return (
        <View accessible accessibilityLabel={t('logos')} style={{ flexDirection: 'row' }}>
            {(['claude', 'openai', 'grok'] as const).map((provider, index) => (
                <View key={provider} style={{ width: 24, height: 24, borderRadius: 12, marginStart: index ? -5 : 0, backgroundColor: '#ffffff', borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center' }}>
                    <ProviderLogo provider={provider} size={13} color="#0a0a0a" />
                </View>
            ))}
        </View>
    )
}

function PerkLine({ perk, compact, onModels }: { perk: (typeof PERKS)[number]; compact?: boolean; onModels?: () => void }) {
    const t = useTranslations('mobileBilling.paywall.perks')
    const theme = useTheme()
    const locale = useLocale()
    const bold = (chunks: ReactNode) => <AppText style={{ color: theme.foreground, fontFamily: fonts.medium }}>{chunks}</AppText>
    const text = perk.key === 'apps' ? t.rich('apps', { b: bold, count: formatNumber(APPS_COUNT, locale) }) : t.rich(perk.key, { b: bold })
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: compact ? 40 : 48 }}>
            <IconTile symbol={perk.icon} />
            <AppText variant="callout" tone="muted" style={{ flex: 1 }}>
                {text}
            </AppText>
            {perk.key === 'subscriptions' && <ProviderTrio />}
            {perk.key === 'subscriptions' && onModels && (
                <Pressable accessibilityRole="button" accessibilityLabel={t('modelsInfo')} onPress={onModels} hitSlop={4} style={({ pressed }) => ({ width: 36, height: 36, marginEnd: -spacing.sm, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
                    <Icon name="info" size={18} color={theme.mutedForeground} />
                </Pressable>
            )}
        </View>
    )
}

export function PerksCard({ compact, onModels }: { compact?: boolean; onModels?: () => void }) {
    const theme = useTheme()
    return (
        <View style={{ alignSelf: 'stretch', backgroundColor: theme.card, borderRadius: 24, borderCurve: 'continuous', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            {PERKS.map(perk => (
                <PerkLine key={perk.key} perk={perk} compact={compact} onModels={onModels} />
            ))}
        </View>
    )
}

// One choice among several: the chosen one keeps only the BorderBeam, never a tinted background.
export function ChoiceCard({ selected, disabled, onPress, label, children, minHeight = 68 }: { selected: boolean; disabled?: boolean; onPress: () => void; label: string; children: ReactNode; minHeight?: number }) {
    const theme = useTheme()
    const radius = 20
    return (
        <Pressable
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected, disabled }}
            disabled={disabled}
            onPress={() => {
                Haptics.selectionAsync()
                onPress()
            }}
            style={({ pressed }) => ({ minHeight, borderRadius: radius, borderCurve: 'continuous', borderWidth: 1, borderColor: selected ? 'transparent' : theme.border, backgroundColor: theme.card, opacity: disabled ? 0.6 : pressed ? 0.85 : 1, justifyContent: 'center' })}
        >
            {selected && <BorderBeam radius={radius} surface={theme.card} />}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
                <Radio checked={selected} />
                <View style={{ flex: 1 }}>{children}</View>
            </View>
        </Pressable>
    )
}

function Radio({ checked }: { checked: boolean }) {
    const theme = useTheme()
    return (
        <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: checked ? theme.foreground : withAlpha(theme.foreground, 0.2), alignItems: 'center', justifyContent: 'center' }}>
            {checked && <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: theme.foreground }} />}
        </View>
    )
}

export function Price({ value, unit, loading }: { value: string | null; unit?: string; loading?: boolean }) {
    if (loading || value === null) return <Skeleton style={{ width: 64, height: 20, borderRadius: 6 }} />
    return (
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 2 }}>
            <AppText maxFontSizeMultiplier={OFFER_TEXT_SCALE} style={{ fontSize: 19, lineHeight: 24, fontFamily: fonts.medium, fontVariant: ['tabular-nums'] }}>
                {value}
            </AppText>
            {unit && (
                <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={OFFER_TEXT_SCALE}>
                    {unit}
                </AppText>
            )}
        </View>
    )
}

function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
    return (
        <Pressable accessibilityRole="link" hitSlop={10} onPress={onPress} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
            <AppText variant="footnote" tone="muted">
                {label}
            </AppText>
        </Pressable>
    )
}

export function LegalLinks({ onTerms, onPrivacy, onRestore }: { onTerms: () => void; onPrivacy: () => void; onRestore: () => void }) {
    const t = useTranslations('mobileBilling.paywall.links')
    return (
        <View style={{ flexDirection: 'row', justifyContent: 'center', columnGap: spacing.xl, flexWrap: 'wrap' }}>
            <TextLink label={t('terms')} onPress={onTerms} />
            <TextLink label={t('privacy')} onPress={onPrivacy} />
            <TextLink label={t('restore')} onPress={onRestore} />
        </View>
    )
}

// The store gave no price, or not every one a screen sells (offline, an error, a product it lacks):
// in place of the offers, a way to ask again, and at the onboarding a way out through the web.
export type Unpriced = { onRetry: () => void }

export function PricesUnavailable({ onRetry }: Unpriced) {
    const t = useTranslations('mobileBilling.unpriced')
    return (
        <Animated.View entering={FADE_IN} style={{ alignSelf: 'stretch', gap: spacing.md }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                {t('title')}
            </AppText>
            <Button label={t('retry')} size="lg" symbol="refresh-cw" onPress={onRetry} />
        </Animated.View>
    )
}

export type PlanDates = { trialEndsAt: Date | null; renewsAt: Date | null; endsAt: Date | null }

export function planDates(plan: StoreBilling['plan']): PlanDates {
    return {
        trialEndsAt: plan.status === 'trialing' && plan.trialEndsAt ? new Date(plan.trialEndsAt) : null,
        renewsAt: plan.renewsAt ? new Date(plan.renewsAt) : null,
        endsAt: plan.cancelAt ? new Date(plan.cancelAt) : null,
    }
}

// The next date of the plan: its end once renewal is off, the end of its trial, or its renewal.
export function usePlanTerm(): (dates: PlanDates) => string | null {
    const t = useTranslations('mobileBilling.subscription')
    const locale = useLocale()
    const date = (value: Date) => formatDate(value, locale, { day: 'numeric', month: 'long' })
    return ({ trialEndsAt, renewsAt, endsAt }) => (endsAt ? t('ends', { date: date(endsAt) }) : trialEndsAt ? t('trialEnds', { date: date(trialEndsAt) }) : renewsAt ? t('renews', { date: date(renewsAt) }) : null)
}
