import { useNavigation, useRoute } from 'expo-router'
import { useTranslations } from 'use-intl'

import { SegmentedControl } from '@/components/ui/SegmentedControl'
import type { SystemSymbolIcon } from '@/components/ui/system-symbols'

type ProfileTabName = 'index' | 'routines' | 'files' | 'computer' | 'settings'

const TABS: { name: ProfileTabName; label: 'apps' | 'routines' | 'files' | 'computer' | 'settings'; icon: SystemSymbolIcon }[] = [
    { name: 'index', label: 'apps', icon: 'layout-grid' },
    { name: 'routines', label: 'routines', icon: 'clock' },
    { name: 'files', label: 'files', icon: 'folder' },
    { name: 'computer', label: 'computer', icon: 'monitor' },
    { name: 'settings', label: 'settings', icon: 'settings' },
]

// The sections of a coworker's card, under its top (RER-1525): the system's segmented picker, icons only,
// each read by its name.
export function ProfileTabs() {
    const t = useTranslations('mobileCoworker.profile.tabs')
    const navigation = useNavigation()
    const current = useRoute().name as ProfileTabName
    const open = (name: ProfileTabName) => {
        if (name !== current) navigation.navigate(name as never)
    }

    return <SegmentedControl options={TABS.map(tab => ({ value: tab.name, label: t(tab.label), icon: tab.icon }))} value={current} onChange={open} />
}
