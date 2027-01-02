import { TAB_ICONS } from '@rerun/cloud-mobile/tab-icons'
import { NativeTabs } from 'expo-router/native-tabs'
import { useTranslations } from 'use-intl'

import { useAuth } from '@/auth/AuthProvider'
import { tabHaptics } from '@/components/home/tab-haptics'
import { useIsSplit } from '@/components/layout/PaneSize'
import { useTheme } from '@/theme/theme'
import { withAlpha } from '@/theme/tokens'

// The Home and the places of the workspace, one tap apart on a phone: the system's tab bar, icons only,
// each read by its name. The icons are the app's own images at 24 pt: SF Symbols draw up to 31 pt there.
// A wide window (an iPad) hides it, its rail beside the list reaching them, and keeps the screens where
// they are so crossing the width keeps them. The files are named `-tab` so they leave `/brain`, `/vault`
// and `/settings` to the stack, where a conversation or a link opens them over everything. The search is
// the system's own search tab: iOS sets it apart, round, at the right of the bar; Android, which has
// none, lays it in the bar as its last icon.
export default function HomeTabs() {
    const t = useTranslations('mobileHome')
    const theme = useTheme()
    const split = useIsSplit()
    const features = useAuth().me?.workspace.features
    return (
        <NativeTabs
            hidden={split}
            screenListeners={tabHaptics}
            backBehavior="initialRoute"
            labelVisibilityMode="unlabeled"
            tintColor={theme.foreground}
            iconColor={{ default: theme.mutedForeground, selected: theme.foreground }}
            backgroundColor={theme.background}
            indicatorColor={theme.muted}
            rippleColor={withAlpha(theme.foreground, 0.08)}
        >
            <NativeTabs.Trigger name="index" accessibilityLabel={t('rail.coworkers')}>
                <NativeTabs.Trigger.Icon src={TAB_ICONS.users} renderingMode="template" />
                <NativeTabs.Trigger.Label hidden />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="brain-tab" hidden={features?.brain === false} accessibilityLabel={t('rail.brain')}>
                <NativeTabs.Trigger.Icon src={TAB_ICONS.brain} renderingMode="template" />
                <NativeTabs.Trigger.Label hidden />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="vault-tab" hidden={features?.vault === false} accessibilityLabel={t('rail.vault')}>
                <NativeTabs.Trigger.Icon src={TAB_ICONS['lock-keyhole']} renderingMode="template" />
                <NativeTabs.Trigger.Label hidden />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="settings-tab" accessibilityLabel={t('rail.settings')}>
                <NativeTabs.Trigger.Icon src={TAB_ICONS.settings} renderingMode="template" />
                <NativeTabs.Trigger.Label hidden />
            </NativeTabs.Trigger>
            <NativeTabs.Trigger name="search-tab" role="search" accessibilityLabel={t('search.title')}>
                <NativeTabs.Trigger.Icon src={TAB_ICONS.search} renderingMode="template" />
                <NativeTabs.Trigger.Label hidden />
            </NativeTabs.Trigger>
        </NativeTabs>
    )
}
