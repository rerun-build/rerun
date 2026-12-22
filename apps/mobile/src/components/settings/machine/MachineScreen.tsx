import { isMachineAway, isMachineStrained, MACHINE_SPECS, machineMeterLevel, machineMeterShares } from '@rerun/contracts'
import { formatNumber } from '@rerun/i18n/format'
import { View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { UsageBar } from '@/components/providers/bits'
import { MoodDot } from '@/components/settings/machine/MachineMood'
import { useMachineLine, type MachineLine } from '@/components/settings/machine/useMachineLine'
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

function MachineBody({ line }: { line: MachineLine }) {
    const t = useTranslations('mobileSettings.machine')
    const biggerMachine = usePurchaseSheet('machine')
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
    const line = useMachineLine()
    return (
        <SettingsSheet title={t('title')}>
            {line === undefined ? (
                <View style={{ gap: spacing.lg }}>
                    <Skeleton style={{ height: 112, borderRadius: 18 }} />
                    <Skeleton style={{ height: 168, borderRadius: 18 }} />
                </View>
            ) : (
                line && <MachineBody line={line} />
            )}
        </SettingsSheet>
    )
}
