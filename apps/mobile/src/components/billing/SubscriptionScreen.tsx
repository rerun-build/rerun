import { creditTone, type BillingProvider, type CreditTone, type MachineSize, type StoreProvider } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { usePlanTerm, type PlanDates, type PlanInterval } from '@/components/billing/bits'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { ICON_ROW_INSET, Section, Separator, SettingsRow } from '@/components/ui/GroupedList'
import type { IconName } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { fonts, spacing } from '@/theme/tokens'

export type SubscriptionAddon = 'machine' | 'storage' | 'linkedin' | 'whatsapp' | 'slack' | 'telegram'

export type SubscriptionView = PlanDates & {
    // Who bills the plan: a store, Stripe from the web, or nobody yet (a trial without a card).
    source: BillingProvider | null
    interval: PlanInterval | null
    credits: number
    // The whole credit the balance comes from: null from a hub that does not say, the balance then stays plain.
    creditTotal: number | null
    machine: MachineSize
    storageGb: number
    accounts: { linkedin: number; whatsapp: number; slack: number; telegram: number }
}

type SubscriptionScreenProps = {
    // Null while the hub answers.
    view: SubscriptionView | null
    // The store of this phone: only a plan it bills is managed from here.
    store: StoreProvider
    // A US storefront may send to the web account.
    webCheckout: boolean
    onUpgrade: (() => void) | null
    onManage: () => void
    onRestore: () => void
    onWeb: () => void
    onAddCredit: (() => void) | null
    addons?: readonly SubscriptionAddon[]
    onAddon: (addon: SubscriptionAddon) => void
}

const ADDON_ICONS: Record<SubscriptionAddon, IconName> = { machine: 'cpu', storage: 'database', linkedin: 'user', whatsapp: 'message-circle', slack: 'messages-square', telegram: 'send' }
export const ADDONS: readonly SubscriptionAddon[] = ['machine', 'storage', 'linkedin', 'whatsapp', 'slack', 'telegram']

// Orange under a quarter of the credit left, red under a tenth, as in the workspace menu of the web.
const BALANCE_TONES: Record<CreditTone, 'default' | 'warning' | 'destructive'> = { ok: 'default', low: 'warning', critical: 'destructive', out: 'destructive' }

function useAddonValue(view: SubscriptionView) {
    const t = useTranslations('mobileBilling.subscription')
    return (addon: SubscriptionAddon): string | null => {
        if (addon === 'machine') return t(`size.${view.machine}`)
        if (addon === 'storage') return view.storageGb ? t('storageValue', { gb: view.storageGb }) : null
        const count = view.accounts[addon]
        return count ? t('accounts', { count }) : null
    }
}

// The Subscription page of the settings: the plan, the credit and the options, each bought through
// the store of this phone.
export function SubscriptionScreen(props: SubscriptionScreenProps) {
    const t = useTranslations('mobileBilling.subscription')
    return <SettingsSheet title={t('title')}>{props.view ? <ListBody {...props} view={props.view} /> : <SubscriptionSkeleton />}</SettingsSheet>
}

function PlanSummary({ view }: { view: SubscriptionView }) {
    const t = useTranslations('mobileBilling.subscription')
    const term = usePlanTerm()
    const line = [view.interval ? t(view.interval) : null, term(view), view.source ? t(`source.${view.source === 'stripe' ? 'web' : view.source}`) : null].filter(Boolean)
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <GlassStatus size="sm" />
            <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
                    <AppText style={{ fontSize: 17, lineHeight: 22, fontFamily: fonts.semibold }}>{t('pro')}</AppText>
                    {view.trialEndsAt ? <Badge label={t('trial')} tone="brand" size="xs" /> : null}
                </View>
                {line.length > 0 && (
                    <AppText variant="footnote" tone="muted">
                        {line.join(' · ')}
                    </AppText>
                )}
            </View>
        </View>
    )
}

function ListBody({ view, store, webCheckout, onUpgrade, onManage, onRestore, onWeb, onAddCredit, addons = ADDONS, onAddon }: SubscriptionScreenProps & { view: SubscriptionView }) {
    const t = useTranslations('mobileBilling.subscription')
    const locale = useLocale()
    const valueOf = useAddonValue(view)
    const managedHere = view.source === store
    const webBilled = view.source === 'stripe'
    return (
        <>
            <Section title={t('plan')}>
                <View style={{ padding: spacing.lg }}>
                    <PlanSummary view={view} />
                </View>
                {onUpgrade && (
                    <>
                        <Separator />
                        <SettingsRow label={t('upgrade')} icon="arrow-up-right" accessory="chevron" onPress={onUpgrade} />
                    </>
                )}
                {managedHere && (
                    <>
                        <Separator />
                        <SettingsRow label={t(`manage.${store}`)} icon="arrow-up-right" accessory="external" onPress={onManage} />
                    </>
                )}
                {webBilled && webCheckout && (
                    <>
                        <Separator />
                        <SettingsRow label={t('web')} icon="globe" accessory="external" onPress={onWeb} />
                    </>
                )}
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow label={t('restore')} icon="refresh-cw" onPress={onRestore} />
            </Section>
            <Section title={t('credit')}>
                <SettingsRow testID="row-balance" label={t('balance', { amount: formatNumber(view.credits, locale) })} icon="circle-dollar-sign" tone={view.creditTotal === null ? 'default' : BALANCE_TONES[creditTone(view.credits, view.creditTotal)]} />
                {onAddCredit && (
                    <>
                        <Separator inset={ICON_ROW_INSET} />
                        <SettingsRow label={t('addCredit')} icon="plus" accessory="chevron" onPress={onAddCredit} />
                    </>
                )}
            </Section>
            <Section title={t('options')}>
                {addons.map((addon, index) => (
                    <View key={addon}>
                        {index > 0 && <Separator inset={ICON_ROW_INSET} />}
                        <SettingsRow label={t(`addon.${addon}`)} icon={ADDON_ICONS[addon]} value={valueOf(addon) ?? t('off')} accessory="chevron" onPress={() => onAddon(addon)} />
                    </View>
                ))}
            </Section>
        </>
    )
}

function SubscriptionSkeleton() {
    return (
        <View style={{ gap: spacing.lg }}>
            <Skeleton style={{ height: 120, borderRadius: 18 }} />
            <Skeleton style={{ height: 112, borderRadius: 18 }} />
            <Skeleton style={{ height: 280, borderRadius: 18 }} />
        </View>
    )
}
