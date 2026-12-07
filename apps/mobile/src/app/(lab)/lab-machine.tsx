import { useLocalSearchParams } from 'expo-router'
import { ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MachineBannerView, MachineRecapView } from '@/components/home/MachineBanner'
import { AppText } from '@/components/ui/AppText'
import { ThemeScope, useTheme } from '@/theme/theme'
import { spacing, type ColorScheme } from '@/theme/tokens'

// Dev only: every state of the Home's machine banner (RER-405).
//   /lab-machine?scheme=dark
const NONE = { diskLevel: null, diskUsedGib: null, diskGib: null, memoryLimitGb: null }
const ALERTS = [
    { label: 'Saturated', alert: { kind: 'saturated' as const, ...NONE } },
    { label: 'Memory full', alert: { kind: 'memory' as const, ...NONE, memoryLimitGb: 6.8 } },
    { label: 'Disk nearly full', alert: { kind: 'disk' as const, ...NONE, diskLevel: 'full' as const, diskUsedGib: 18.6, diskGib: 20 } },
    { label: 'Every processor busy', alert: { kind: 'cpu' as const, ...NONE } },
    { label: 'Disk filling up', alert: { kind: 'disk' as const, ...NONE, diskLevel: 'warn' as const, diskUsedGib: 16.4, diskGib: 20 } },
]
// RER-781: the machine was saturated while nobody was looking.
const RECAPS = [
    { label: 'Full while away', recap: { hours: [...Array(6).fill(0), 15, 60, 60, 60, 60, 36, 0, 0, 0, 0, 0, 0, 24, 41, 52, 38, 0, 0], failedTasks: 6, size: 'small' as const, lastSaturatedAt: '2026-12-05T06:47:00.000Z' } },
    { label: 'Full 25 min, nothing failed', recap: { hours: [...Array(20).fill(0), 14, 11, 0, 0], failedTasks: 0, size: 'small' as const, lastSaturatedAt: '2026-12-05T06:10:00.000Z' } },
]

export default function MachineLab() {
    const params = useLocalSearchParams<{ scheme?: ColorScheme }>()
    return (
        <ThemeScope scheme={params.scheme === 'dark' ? 'dark' : 'light'}>
            <Banners />
        </ThemeScope>
    )
}

function Banners() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    return (
        <ScrollView style={{ flex: 1, backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl }}>
            {ALERTS.map(({ label, alert }) => (
                <MachineBannerLabel key={label} label={label}>
                    <MachineBannerView alert={alert} />
                </MachineBannerLabel>
            ))}
            {RECAPS.map(({ label, recap }) => (
                <MachineBannerLabel key={label} label={label}>
                    <MachineRecapView recap={recap} onDismiss={() => {}} />
                </MachineBannerLabel>
            ))}
        </ScrollView>
    )
}

function MachineBannerLabel({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <>
            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xs }}>
                {label}
            </AppText>
            {children}
        </>
    )
}
