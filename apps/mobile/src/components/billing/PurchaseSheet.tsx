import { formatNumber } from '@rerun/i18n/format'
import { ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import { ChoiceCard, OFFER_TEXT_SCALE, PricesUnavailable, type PurchaseStatus, type Unpriced } from '@/components/billing/bits'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import type { IconName } from '@/components/ui/Icon'
import { IconTile } from '@/components/ui/IconTile'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { Skeleton } from '@/components/ui/Skeleton'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

export type PurchaseKind = 'credit' | 'machine' | 'storage' | 'slot'

// What the store sells for one need; `price` is the store's displayPrice, monthly unless `kind` is credit.
export type PurchaseOption =
    | { id: string; price: string; current?: boolean; kind: 'credit'; credits: number }
    | { id: string; price: string; current?: boolean; kind: 'machine'; size: 'medium' | 'large'; cpu: number; ram: number }
    | { id: string; price: string; current?: boolean; kind: 'storage'; gb: number }
    | { id: string; price: string; current?: boolean; kind: 'slot'; accounts: number }

type PurchaseSheetProps = {
    kind: PurchaseKind
    // Null while the store prices them.
    options: PurchaseOption[] | null
    selectedId: string | null
    // The app whose accounts a slot adds (LinkedIn Pro…).
    app?: string
    // Opened by a need (credit used up, machine full) rather than from the Subscription screen.
    reason: boolean
    status: PurchaseStatus
    onSelect: (id: string) => void
    onBuy: () => void
    // A US storefront may also buy the credit on the web.
    onWeb?: () => void
    onClose: () => void
    // What the web already gives the workspace of this option, beside the store's levels.
    held?: string | null
    // The store gave no price: the options give way to a retry.
    unpriced?: Unpriced | null
    // The store sells nothing here: the options give way to the host to buy it on.
    notSold?: string | null
}

const KIND_ICONS: Record<PurchaseKind, IconName> = { credit: 'circle-dollar-sign', machine: 'cpu', storage: 'database', slot: 'user-plus' }

function useOptionText() {
    const t = useTranslations('mobileBilling')
    const locale = useLocale()
    return (option: PurchaseOption): { title: string; detail: string | null } => {
        switch (option.kind) {
            case 'credit':
                return { title: t('sheet.credit.pack', { count: formatNumber(option.credits, locale) }), detail: null }
            case 'machine':
                return { title: t(`subscription.size.${option.size}`), detail: t('sheet.machine.specs', { cpu: option.cpu, ram: option.ram }) }
            case 'storage':
                return { title: t('sheet.storage.level', { gb: option.gb }), detail: null }
            case 'slot':
                return { title: t('subscription.accounts', { count: option.accounts }), detail: null }
        }
    }
}

export function PurchaseSheet({ kind, options, selectedId, app, reason, status, onSelect, onBuy, onWeb, onClose, held, unpriced, notSold }: PurchaseSheetProps) {
    const t = useTranslations('mobileBilling')
    const insets = useSafeAreaInsets()
    const theme = useTheme()
    const selected = options?.find(option => option.id === selectedId) ?? options?.find(option => !option.current) ?? null
    const recurring = kind !== 'credit'
    const title = kind === 'slot' ? t('sheet.slot.title', { app: app ?? '' }) : t(`sheet.${kind}.title`)
    const line = status === 'failed' ? t('paywall.failed') : status === 'unapplied' ? t('paywall.unapplied') : recurring ? t('paywall.renew.monthly') : null

    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.lg, gap: spacing.xl }}>
            <SheetHeader title="" onClose={onClose} />
            <View style={{ alignItems: 'center', gap: spacing.sm, marginTop: -spacing.lg }}>
                <View style={{ transform: [{ scale: 1.5 }], marginBottom: spacing.sm }}>
                    <IconTile symbol={KIND_ICONS[kind]} />
                </View>
                <AppText accessibilityRole="header" style={{ fontSize: 24, lineHeight: 30, letterSpacing: -0.5, fontFamily: fonts.semibold, textAlign: 'center' }}>
                    {title}
                </AppText>
                {reason && (
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t(`sheet.${kind}.reason`)}
                    </AppText>
                )}
                {held ? (
                    <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                        {held}
                    </AppText>
                ) : null}
            </View>
            {notSold ? (
                <Animated.View entering={FADE_IN}>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                        {t('sheet.notSold', { host: notSold })}
                    </AppText>
                </Animated.View>
            ) : unpriced ? (
                <PricesUnavailable {...unpriced} />
            ) : (
                <Offers {...{ options, selected, recurring, status, line, onSelect, onBuy, onWeb }} />
            )}
        </ScrollView>
    )
}

type OffersProps = Pick<PurchaseSheetProps, 'options' | 'status' | 'onSelect' | 'onBuy' | 'onWeb'> & { selected: PurchaseOption | null; recurring: boolean; line: string | null }

function Offers({ options, selected, recurring, status, line, onSelect, onBuy, onWeb }: OffersProps) {
    const t = useTranslations('mobileBilling')
    return (
        <>
            {options ? <Rows options={options} selectedId={selected?.id ?? null} recurring={recurring} disabled={status === 'buying'} onSelect={onSelect} /> : <RowsSkeleton />}
            <View style={{ gap: spacing.md }}>
                <Button label={!selected ? t('sheet.choose') : recurring ? t('sheet.subscribe', { price: selected.price }) : t('sheet.buy', { price: selected.price })} size="lg" onPress={onBuy} loading={status === 'buying'} disabled={!selected || status === 'buying' || selected.current} />
                {onWeb && <Button label={t('sheet.web')} variant="outline" size="md" symbol="arrow-up-right" onPress={onWeb} disabled={status === 'buying'} />}
                {line && (
                    <Animated.View key={line} entering={FADE_IN}>
                        <AppText variant="footnote" tone={status === 'failed' || status === 'unapplied' ? 'destructive' : 'muted'} style={{ textAlign: 'center' }} accessibilityLiveRegion="polite">
                            {line}
                        </AppText>
                    </Animated.View>
                )}
            </View>
        </>
    )
}

type ListProps = { options: PurchaseOption[]; selectedId: string | null; recurring: boolean; disabled: boolean; onSelect: (id: string) => void }

function Rows({ options, selectedId, recurring, disabled, onSelect }: ListProps) {
    const t = useTranslations('mobileBilling.sheet')
    const textOf = useOptionText()
    return (
        <View accessibilityRole="radiogroup" style={{ gap: 10 }}>
            {options.map(option => {
                const text = textOf(option)
                return (
                    <ChoiceCard key={option.id} selected={option.id === selectedId} disabled={disabled} onPress={() => onSelect(option.id)} label={text.title} minHeight={60}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                            <View style={{ flex: 1, gap: 2 }}>
                                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                                    <AppText variant="headline" maxFontSizeMultiplier={OFFER_TEXT_SCALE}>
                                        {text.title}
                                    </AppText>
                                    {option.current && <Badge label={t('current')} size="xs" />}
                                </View>
                                {text.detail && (
                                    <AppText variant="footnote" tone="muted">
                                        {text.detail}
                                    </AppText>
                                )}
                            </View>
                            <AppText variant="callout" medium maxFontSizeMultiplier={OFFER_TEXT_SCALE} style={{ fontVariant: ['tabular-nums'] }}>
                                {recurring ? t('perMonth', { price: option.price }) : option.price}
                            </AppText>
                        </View>
                    </ChoiceCard>
                )
            })}
        </View>
    )
}

function RowsSkeleton() {
    return (
        <View style={{ gap: 10 }}>
            {[0, 1, 2].map(index => (
                <Skeleton key={index} style={{ height: 60, borderRadius: 20 }} />
            ))}
        </View>
    )
}
