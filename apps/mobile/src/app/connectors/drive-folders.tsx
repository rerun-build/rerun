import { withFolder, withoutFolder, type DriveFolderPicks } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { setVaultDriveScope } from '@/api/vault'
import { DriveFolderPicker } from '@/components/connectors/DriveFolderPicker'
import { useConnectors } from '@/components/connectors/useConnectors'
import { PillButton } from '@/components/ui/PillButton'
import { SearchField } from '@/components/ui/SearchField'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { spacing } from '@/theme/tokens'

// The folders a Google Drive or OneDrive account is held to, ticked in the tree of its drive or found by name.
// Saved only with at least one folder: none would reach nothing.
export default function DriveFoldersSheet() {
    const { id } = useLocalSearchParams<{ id: string }>()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileConnectors.driveAccess')
    const door = useConnectors(null)
    const entry = door.vault?.entries.find(candidate => candidate.id === id) ?? null
    const [picks, setPicks] = useState<DriveFolderPicks | null>(null)
    const [query, setQuery] = useState('')
    const [saving, setSaving] = useState(false)
    if (!entry || !door.caller || entry.driveFolders === undefined) return null
    const caller = door.caller
    const chosen = picks ?? entry.driveFolders ?? []

    const save = () => {
        setSaving(true)
        setVaultDriveScope(caller, entry.id, chosen).then(
            () => {
                door.reload()
                router.back()
            },
            err => {
                setSaving(false)
                Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
            },
        )
    }

    // The header, the search and the button stay in place; only the folders scroll between them. Kept as
    // a view of its own: flattened, its children would be laid over the header by react-native-screens.
    return (
        <View collapsable={false} style={{ flex: 1, width: '100%', maxWidth: 540, alignSelf: 'center', paddingTop: spacing.lg, paddingBottom: Math.max(insets.bottom, spacing.lg), paddingHorizontal: 20, gap: spacing.lg }}>
            <SheetHeader title={chosen.length > 0 ? t('folderCount', { count: chosen.length }) : t('someFolders')} onClose={() => router.back()} />
            <View style={{ flexDirection: 'row' }}>
                <SearchField value={query} onChangeText={setQuery} placeholder={t('search')} />
            </View>
            <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
                <DriveFolderPicker caller={caller} itemId={entry.id} top={entry.slug === 'onedrive' ? 'myFiles' : 'myDrive'} query={query} picks={chosen} onToggle={(pick, on) => setPicks(on ? withFolder(chosen, pick) : withoutFolder(chosen, pick.folderId))} />
            </ScrollView>
            <PillButton label={chosen.length > 0 ? t('save') : t('pickOne')} onPress={save} loading={saving} disabled={chosen.length === 0 || !entry.canChange} />
        </View>
    )
}
