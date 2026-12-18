import { Redirect } from 'expo-router'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { LAST_CONVERSATION } from '@/components/chat/conversation-pages'
import { HomeScreen } from '@/components/home/HomeScreen'
import { SideRail } from '@/components/home/SideRail'
import { useIsSplit } from '@/components/layout/PaneSize'
import { SideShell } from '@/components/layout/SideShell'
import { AppText } from '@/components/ui/AppText'
import { useChiefOfStaff } from '@/data/useForemanName'
import { spacing } from '@/theme/tokens'

// On a wide window the Home is the sidebar: the stack opens on Rerun's conversation instead. An
// organization's workspace has none, and leaves that side empty until a coworker is picked.
export default function Home() {
    const split = useIsSplit()
    const chiefOfStaff = useChiefOfStaff()
    const t = useTranslations('mobileHome')
    if (split && chiefOfStaff) return <Redirect href={{ pathname: '/chat/[id]', params: { id: LAST_CONVERSATION } }} />
    if (split) return <NothingOpen />
    return (
        <SideShell panel={<SideRail />} closeLabel={t('rail.close')}>
            <HomeScreen />
        </SideShell>
    )
}

function NothingOpen() {
    const t = useTranslations('mobileHome')
    return (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl }}>
            <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                {t('split.pick')}
            </AppText>
        </View>
    )
}
