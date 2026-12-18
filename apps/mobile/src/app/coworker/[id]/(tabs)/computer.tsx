import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { CoworkerPage } from '@/components/coworker/CoworkerPage'
import { useProfileOfTab } from '@/components/coworker/profile/profile-context'
import { AppText } from '@/components/ui/AppText'
import { Card } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// The coworker's own screen, opened full screen: live while it works, asleep while it is switched off.
export default function CoworkerComputerTab() {
    const profile = useProfileOfTab()
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.profile')
    const working = !profile.switchedOff && profile.view?.agent.status === 'working'
    return (
        <CoworkerPage title={t('tabs.computer')} onBack={profile.back}>
            <Card>
                <View style={{ padding: spacing.lg, gap: spacing.lg }}>
                    <View style={{ aspectRatio: 4 / 3, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center', gap: spacing.sm }}>
                        <Icon name="monitor" size={40} color={theme.mutedForeground} />
                        <AppText variant="footnote" tone="muted">
                            {profile.switchedOff ? t('computerOff') : working ? t('computerLive') : t('computerIdle')}
                        </AppText>
                    </View>
                    <PillButton label={t('openScreen')} onPress={profile.openScreen} disabled={profile.switchedOff} />
                </View>
            </Card>
            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                {working ? t('computerWorking', { name: profile.name }) : t('computerWakes', { name: profile.name })}
            </AppText>
        </CoworkerPage>
    )
}
