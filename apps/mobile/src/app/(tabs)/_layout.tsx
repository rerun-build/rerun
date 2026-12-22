import { TabList, Tabs, TabSlot, TabTrigger } from 'expo-router/ui'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { InTab } from '@/components/layout/InTab'
import { useIsSplit } from '@/components/layout/PaneSize'
import { TabBar, TabButton, tabBarHeight } from '@/components/layout/TabBar'

// The Home and the places of the workspace, one tap apart on a phone. A wide window (an iPad) draws none:
// its rail beside the list reaches them. The files are named `-tab` so they leave `/brain`, `/vault` and
// `/settings` to the stack, where a conversation or a link opens them over everything.
export default function HomeTabs() {
    const t = useTranslations('mobileHome')
    const insets = useSafeAreaInsets()
    const split = useIsSplit()
    const features = useAuth().me?.workspace.features
    return (
        <Tabs options={{ backBehavior: 'initialRoute' }} style={{ flex: 1 }}>
            <InTab barHeight={split ? null : tabBarHeight(insets.bottom)}>
                <TabSlot />
            </InTab>
            <TabList asChild>
                <TabBar hidden={split}>
                    <TabTrigger name="index" href="/" asChild>
                        <TabButton icon="users" label={t('rail.coworkers')} />
                    </TabTrigger>
                    <TabTrigger name="brain-tab" href="/brain-tab" asChild>
                        <TabButton icon="brain" label={t('rail.brain')} hidden={features?.brain === false} />
                    </TabTrigger>
                    <TabTrigger name="vault-tab" href="/vault-tab" asChild>
                        <TabButton icon="lock-keyhole" label={t('rail.vault')} hidden={features?.vault === false} />
                    </TabTrigger>
                    <TabTrigger name="settings-tab" href="/settings-tab" asChild>
                        <TabButton icon="settings" label={t('rail.settings')} />
                    </TabTrigger>
                </TabBar>
            </TabList>
        </Tabs>
    )
}
