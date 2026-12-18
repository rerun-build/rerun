import * as DocumentPicker from 'expo-document-picker'
import { useState } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchSharedFiles } from '@/api/brain'
import { rawFileUrl } from '@/api/files'
import { uploadSharedFile } from '@/api/uploads'
import { EmptyState, TreeRow } from '@/components/brain/BrainParts'
import { useCaller } from '@/auth/useCaller'
import { refreshBrain, useBrainRead } from '@/components/brain/useBrain'
import { Skeleton } from '@/components/ui/Skeleton'
import { openViewer } from '@/components/viewer/viewer-store'
import { spacing } from '@/theme/tokens'

const joined = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

export const openSharedFile = (path: string) => openViewer([{ url: rawFileUrl({ agentId: '', path, scope: 'shared' }), name: path.split('/').at(-1) ?? path }])

// One folder of the workspace's shared folder, its subfolders unfolded in place, a file opened in the
// full-screen viewer.
export function SharedFolder({ path, depth }: { path: string; depth: number }) {
    const t = useTranslations('mobileBrain')
    const folder = useBrainRead(`files:${path}`, caller => fetchSharedFiles(caller, path))
    const [open, setOpen] = useState<string[]>([])
    const toggle = (name: string) => setOpen(current => (current.includes(name) ? current.filter(entry => entry !== name) : [...current, name]))
    if (!folder.value) return folder.failed ? <EmptyState icon="folder" title={t('loadFailed')} /> : <Skeleton style={{ height: 14, width: 120, marginStart: 46 + depth * 18, marginVertical: spacing.md }} />
    const entries = [...folder.value.entries].filter(entry => entry.type !== 'symlink').sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1))
    if (entries.length === 0 && depth === 0) return <EmptyState icon="folder" title={t('noFiles')} />
    return (
        <View style={depth === 0 ? { paddingTop: spacing.sm } : undefined}>
            {entries.map(entry =>
                entry.type === 'dir' ? (
                    <View key={entry.name}>
                        <TreeRow depth={depth} icon="folder" title={entry.name} expandable open={open.includes(entry.name)} onToggle={() => toggle(entry.name)} />
                        {open.includes(entry.name) && <SharedFolder path={joined(path, entry.name)} depth={depth + 1} />}
                    </View>
                ) : (
                    <TreeRow key={entry.name} depth={depth} icon="file" title={entry.name} onPress={() => openSharedFile(joined(path, entry.name))} />
                )
            )}
        </View>
    )
}

// Files picked on the phone, sent into a folder of the shared folder.
export function useImportFiles() {
    const tCommon = useTranslations('mobileCommon')
    const caller = useCaller()
    const [busy, setBusy] = useState(false)
    const pick = async (folder: string): Promise<number> => {
        if (!caller) return 0
        const result = await DocumentPicker.getDocumentAsync({ multiple: true, copyToCacheDirectory: true }).catch(() => null)
        if (!result || result.canceled) return 0
        setBusy(true)
        try {
            for (const asset of result.assets) await uploadSharedFile(caller, asset.uri, asset.name, folder)
            return result.assets.length
        } catch {
            // What landed before the file that was refused is listed all the same.
            Alert.alert(tCommon('errors.generic'))
            return 0
        } finally {
            await refreshBrain(caller, `files:${folder}`, current => fetchSharedFiles(current, folder))
            setBusy(false)
        }
    }
    return { busy, pick }
}
