import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { removeVaultEntry } from '@/api/vault'
import { AccessList, useEntryAccess } from '@/components/connectors/AccessList'
import { ApprovalSetting } from '@/components/connectors/ApprovalSetting'
import { ConnectorLogo } from '@/components/connectors/ConnectorLogo'
import { CreditBillingCard } from '@/components/connectors/CreditBillingCard'
import { DriveAccessSetting } from '@/components/connectors/DriveAccessSetting'
import { SecretValueSetting } from '@/components/connectors/SecretValueSetting'
import { useConnectors } from '@/components/connectors/useConnectors'
import { useUsagePriceText } from '@/components/connectors/UsagePrice'
import { ReconnectButton } from '@/components/connectors/VaultConnected'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { IconTile } from '@/components/ui/IconTile'
import { PillButton } from '@/components/ui/PillButton'
import { runVaultConnect } from '@/lib/oauth-connect'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// An entry of the Vault, in a sheet: who may use it, sign it in again, another account, a secret's
// new value, remove it.
export default function VaultEntrySheet() {
    const { id } = useLocalSearchParams<{ id: string }>()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileConnectors.entry')
    const tCommon = useTranslations('mobileCommon.actions')
    const door = useConnectors(null)
    const entry = door.vault?.entries.find(candidate => candidate.id === id) ?? null
    const access = useEntryAccess({ caller: door.caller, itemId: entry?.id ?? null, entry, onSaved: door.reload })
    const [busy, setBusy] = useState(false)
    const priceText = useUsagePriceText()
    if (!entry || !door.vault || !door.caller) return null
    const caller = door.caller
    const connector = (entry.slug && door.connectors?.find(candidate => candidate.slug === entry.slug)) || { name: entry.name, icon: entry.icon }
    const signedOut = entry.state === 'signedOut'
    const secret = entry.kind === 'secret'
    // Removing an entry is an admin's call on the hub, whoever may change it.
    const canRemove = entry.canChange && door.vault.isAdmin
    const status = entry.state === 'connected' ? { label: t('connected'), tone: 'green' } : signedOut ? { label: t('disconnected'), tone: 'red' } : { label: t('toConnect'), tone: 'neutral' }

    const remove = () =>
        Alert.alert(t('removeConfirm', { name: entry.name }), t('removeConfirmBody'), [
            { text: tCommon('cancel'), style: 'cancel' },
            {
                text: t('remove'),
                style: 'destructive',
                onPress: () =>
                    removeVaultEntry(caller, entry.id).then(
                        () => {
                            door.reload()
                            router.back()
                        },
                        err => Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
                    ),
            },
        ])

    const reconnect = async () => {
        setBusy(true)
        const outcome = await runVaultConnect(caller, entry.id).finally(() => setBusy(false))
        if (outcome.status === 'error') return Alert.alert(t('failed'), outcome.message)
        door.reload()
    }

    return (
        <ScrollView keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) }}>
            <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl, paddingHorizontal: 20 }}>
                <View style={{ alignItems: 'center', gap: 6 }}>
                    {secret ? <IconTile symbol="key" /> : <ConnectorLogo app={connector} size={64} badge={signedOut ? 'failed' : undefined} />}
                    <AppText accessibilityRole="header" medium style={{ marginTop: spacing.md, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, textAlign: 'center' }}>
                        {entry.name}
                    </AppText>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        {entry.account && (
                            <AppText variant="body" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                                {entry.account}
                            </AppText>
                        )}
                        {!secret && <Badge label={status.label} tone={status.tone} size="xs" />}
                    </View>
                    {entry.login && (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {entry.login.site}
                        </AppText>
                    )}
                </View>
                {/* First under the title: the keyboard lifts an Android sheet without shrinking it, so a field lower down ends up under it. */}
                <SecretValueSetting caller={caller} entry={entry} onSaved={door.reload} />
                <CreditBillingCard price={priceText((entry.slug && door.connectors?.find(candidate => candidate.slug === entry.slug)?.usagePrice) || null)} />
                <AccessList vault={door.vault} access={access.access} onChange={access.change} />
                <ApprovalSetting caller={caller} entry={entry} onSaved={door.reload} />
                <DriveAccessSetting caller={caller} entry={entry} onSaved={door.reload} />
                {(entry.slug || canRemove) && (
                    <Card>
                        {entry.slug && (
                            <Pressable onPress={() => router.push({ pathname: '/connectors/connect', params: { slug: entry.slug as string } })} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                                <Icon name="plus" size={19} color={theme.foreground} />
                                <AppText variant="body">{t('anotherAccount', { name: entry.name })}</AppText>
                            </Pressable>
                        )}
                        {entry.slug && canRemove && <Separator />}
                        {canRemove && (
                            <Pressable onPress={remove} accessibilityRole="button" style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                                <Icon name="trash" size={19} color={theme.destructive} />
                                <AppText variant="body" tone="destructive">
                                    {t('remove')}
                                </AppText>
                            </Pressable>
                        )}
                    </Card>
                )}
                {signedOut && entry.signsIn ? <ReconnectButton connector={connector} onPress={() => void reconnect()} busy={busy} /> : <PillButton label={tCommon('done')} onPress={() => router.back()} />}
            </View>
        </ScrollView>
    )
}
