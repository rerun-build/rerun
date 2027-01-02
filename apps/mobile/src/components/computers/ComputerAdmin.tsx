import { ADMIN_DURATIONS, expiryOf, timeLeft, type ComputerAdmin as Admin, type RemoteAdminChange } from '@rerun/contracts'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Card, Separator, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

type ComputerAdminProps = {
    computerName: string
    admin: Admin
    fullAccess: boolean
    onChange: (change: RemoteAdminChange) => void
}

// The web's Admin commands of a computer: the person who linked it lends sudo from the phone, for as long
// as they pick. Turning it off never waits for the password.
export function ComputerAdmin({ computerName, admin, fullAccess, onChange }: ComputerAdminProps) {
    const t = useTranslations('mobileSettings.computers')
    const theme = useTheme()
    const notReady = admin.ready ? null : t('admin.needsPassword', { name: computerName })
    const blocked = !admin.mine ? t('admin.ownerOnly', { owner: admin.ownerName || 'none' }) : admin.on ? null : notReady
    const turnOn = (until: string | null) => onChange({ on: true, until })
    const ask = () =>
        showActionSheet(
            {
                title: t('admin.confirmTitle', { name: computerName }),
                message: t(fullAccess ? 'admin.confirmFullAccess' : 'admin.confirmBody'),
                options: [...ADMIN_DURATIONS.map(duration => t(`durations.${duration}`)), t('admin.cancel')],
                cancelButtonIndex: ADMIN_DURATIONS.length,
            },
            index => {
                const duration = ADMIN_DURATIONS[index]
                if (duration) turnOn(expiryOf(duration))
            },
        )
    const end = admin.until === null ? t('noEnd') : t('endsIn', timeLeft(admin.until))

    return (
        <View style={{ gap: spacing.sm }}>
            <Card>
                <SwitchRow testID="computer-admin" icon="shield-check" label={t('admin.title')} value={admin.on} disabled={!!blocked} onValueChange={on => (on ? ask() : onChange({ on: false, until: null }))} />
                {admin.on && (
                    <>
                        <Separator />
                        {blocked || notReady ? (
                            <SettingsRow label={t('admin.howLong')} value={end} />
                        ) : (
                            <SettingsRow label={t('admin.howLong')} value={end} menu={{ options: ADMIN_DURATIONS.map(duration => ({ value: duration, label: t(`durations.${duration}`) })), selected: admin.until === null ? 'none' : [], onPick: value => turnOn(expiryOf(ADMIN_DURATIONS.find(duration => duration === value) ?? 'tonight')) }} />
                        )}
                    </>
                )}
            </Card>
            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                {blocked ?? (admin.on && admin.pending ? t('admin.waiting', { name: computerName }) : t('admin.hint', { name: computerName }))}
            </AppText>
            {admin.on && fullAccess && (
                <AppText variant="footnote" style={{ paddingHorizontal: spacing.lg, color: theme.warning }}>
                    {t('admin.fullAccess')}
                </AppText>
            )}
        </View>
    )
}
