import { isMachineAway, isMachineStrained, MACHINE_SPECS, machineMeterLevel, machineMeterShares, type MachineUpdateState } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { updateMachine } from '@/api/machine'
import { useAuth, useCan } from '@/auth/AuthProvider'
import { UsageBar } from '@/components/providers/bits'
import { MoodDot } from '@/components/settings/machine/MachineMood'
import { useMachineSettings, type MachineLine } from '@/components/settings/machine/useMachineLine'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { ICON_ROW_INSET, Section, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { usePurchaseSheet } from '@/store/useStoreBilling'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const METERS = ['disk', 'memory', 'cpu'] as const

function Meter({ label, share }: { label: string; share: number | null }) {
    const theme = useTheme()
    const locale = useLocale()
    const level = machineMeterLevel(share)
    const color = level === 'full' ? theme.destructive : level === 'warn' ? theme.warning : undefined
    return (
        <View style={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                <AppText variant="callout" style={{ flex: 1 }}>
                    {label}
                </AppText>
                <AppText variant="footnote" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                    {share === null ? '–' : formatNumber(share, locale, { style: 'percent', maximumFractionDigits: 0 })}
                </AppText>
            </View>
            <UsageBar percent={(share ?? 0) * 100} color={color} />
        </View>
    )
}

// The newer engine the machine could run, for whoever manages it. The restart cuts the runs in progress,
// so it asks first.
function UpdateRow({ update, onStarted }: { update: MachineUpdateState; onStarted: () => void }) {
    const t = useTranslations('mobileSettings.machine.update')
    const tCommon = useTranslations('mobileCommon')
    const { session, me } = useAuth()
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const [starting, setStarting] = useState(false)

    const start = () => {
        if (!accessToken || !workspaceId) return
        setStarting(true)
        updateMachine({ accessToken, workspaceId })
            .then(onStarted, (err: unknown) => Alert.alert(t('action'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly')))
            .finally(() => setStarting(false))
    }
    const ask = () =>
        Alert.alert(t('confirmTitle'), t('confirmDescription'), [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            { text: t('confirm'), isPreferred: true, onPress: start },
        ])

    if (update === 'waiting') return <SettingsRow testID="machine-update" icon="clock" label={t('scheduled')} />
    return <SettingsRow testID="machine-update" icon="refresh-cw" label={t('action')} accessory="chevron" disabled={starting} onPress={ask} />
}

function MachineBody({ line, update, onUpdateStarted }: { line: MachineLine; update: MachineUpdateState | null; onUpdateStarted: () => void }) {
    const t = useTranslations('mobileSettings.machine')
    const biggerMachine = usePurchaseSheet('machine')
    const canUpdate = useCan('workspace.machine')
    const spec = MACHINE_SPECS[line.size]
    const away = isMachineAway(line.mood)
    const shares = machineMeterShares(line, line.diskGib)
    return (
        <>
            <Section>
                <SettingsRow testID="machine-state" icon="server" label={t('name', { size: line.size })} valueIcon={<MoodDot mood={line.mood} />} value={t(`state.${line.mood}`)} />
                <Separator inset={ICON_ROW_INSET} />
                <SettingsRow icon="cpu" label={t('specs', { vcpus: spec.vcpus, memory: spec.memoryGib })} />
            </Section>
            {!away && canUpdate && update && (
                <Section title={update === 'waiting' ? undefined : t(`update.${update}`)}>
                    <UpdateRow update={update} onStarted={onUpdateStarted} />
                </Section>
            )}
            {!away && (
                <Section>
                    {METERS.map((meter, index) => (
                        <View key={meter}>
                            {index > 0 && <Separator />}
                            <Meter label={t(`meter.${meter}`)} share={shares[meter]} />
                        </View>
                    ))}
                </Section>
            )}
            {!away && biggerMachine && (
                <Section>
                    <SettingsRow testID="machine-upgrade" icon="arrow-up-right" label={t('upgrade')} accessory="chevron" tone={isMachineStrained(line.mood) ? 'warning' : 'default'} onPress={biggerMachine} />
                </Section>
            )}
        </>
    )
}

// The workspace's machine, as the workspace menu of the web shows it: its state, how full it is, and
// the way to a larger one.
export function MachineScreen() {
    const t = useTranslations('mobileSettings.machine')
    const { line, update, markUpdateWaiting } = useMachineSettings()
    return (
        <SettingsSheet title={t('title')}>
            {line === undefined ? (
                <View style={{ gap: spacing.lg }}>
                    <Skeleton style={{ height: 112, borderRadius: 18 }} />
                    <Skeleton style={{ height: 168, borderRadius: 18 }} />
                </View>
            ) : (
                line && <MachineBody line={line} update={update} onUpdateStarted={markUpdateWaiting} />
            )}
        </SettingsSheet>
    )
}
