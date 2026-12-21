import { useNavigation, useRoute } from 'expo-router'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { radius } from '@/theme/tokens'

type ProfileTabName = 'index' | 'routines' | 'files' | 'computer' | 'settings'

const TABS: { name: ProfileTabName; label: 'apps' | 'routines' | 'files' | 'computer' | 'settings'; icon: IconName }[] = [
    { name: 'index', label: 'apps', icon: 'layout-grid' },
    { name: 'routines', label: 'routines', icon: 'clock' },
    { name: 'files', label: 'files', icon: 'folder' },
    { name: 'computer', label: 'computer', icon: 'monitor' },
    { name: 'settings', label: 'settings', icon: 'settings' },
]

const BAR_HEIGHT = 60

// The sections of a coworker's card, under its top: a grey bar of icons over their label (RER-1525).
export function ProfileTabs() {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.profile.tabs')
    const navigation = useNavigation()
    const current = useRoute().name as ProfileTabName
    const open = (name: ProfileTabName) => {
        if (name !== current) navigation.navigate(name as never)
    }

    return (
        <View accessibilityRole="tablist" style={{ flexDirection: 'row', height: BAR_HEIGHT, padding: 4, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: theme.card }}>
            {TABS.map(tab => {
                const selected = tab.name === current
                const ink = selected ? theme.foreground : theme.mutedForeground
                return (
                    <Pressable
                        key={tab.name}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                        accessibilityLabel={t(tab.label)}
                        onPress={() => open(tab.name)}
                        style={({ pressed }) => ({ flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radius.lg, borderCurve: 'continuous', backgroundColor: selected ? theme.muted : 'transparent', opacity: pressed ? 0.7 : 1 })}
                    >
                        <Icon name={tab.icon} size={20} color={ink} />
                        <AppText variant="caption" medium={selected} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ color: ink }}>
                            {t(tab.label)}
                        </AppText>
                    </Pressable>
                )
            })}
        </View>
    )
}
