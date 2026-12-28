import type { WorkspaceVaultEntry } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import type { Caller } from '@/api/client'
import { setVaultDriveScope } from '@/api/vault'
import { AppText } from '@/components/ui/AppText'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

function ReachRow({ icon, label, detail, chosen, disabled, onPress }: { icon: IconName; label: string; detail?: string; chosen: boolean; disabled: boolean; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} disabled={disabled} accessibilityRole="radio" accessibilityState={{ checked: chosen, disabled }} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: pressed ? theme.muted : 'transparent', opacity: disabled ? 0.5 : 1 })}>
            <Icon name={icon} size={19} color={theme.foreground} />
            <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="body" numberOfLines={1}>
                    {label}
                </AppText>
                {detail && (
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {detail}
                    </AppText>
                )}
            </View>
            {chosen && <Icon name="check" size={17} color={theme.foreground} />}
        </Pressable>
    )
}

// "Access" of a Google Drive or OneDrive account: the whole drive, or some folders chosen on a page of their own.
// Back to the whole Drive is saved at once; a refusal of the hub puts the choice back and says why.
export function DriveAccessSetting({ caller, entry, onSaved }: { caller: Caller; entry: WorkspaceVaultEntry; onSaved: () => void }) {
    const t = useTranslations('mobileConnectors.driveAccess')
    const [wholeAsked, setWholeAsked] = useState(false)
    if (entry.driveFolders === undefined) return null
    const folders = wholeAsked ? null : entry.driveFolders
    const disabled = !entry.canChange

    const chooseWhole = () => {
        if (folders === null) return
        setWholeAsked(true)
        setVaultDriveScope(caller, entry.id, null).then(
            () => {
                onSaved()
                setWholeAsked(false)
            },
            err => {
                setWholeAsked(false)
                Alert.alert(t('failed'), err instanceof Error ? err.message : undefined)
            },
        )
    }
    const chooseFolders = () => router.push({ pathname: '/connectors/drive-folders', params: { id: entry.id } })

    return (
        <View style={{ gap: spacing.md }}>
            <AppText variant="headline">{t('title')}</AppText>
            <Card>
                <ReachRow icon="globe" label={t('wholeDrive')} chosen={folders === null} disabled={disabled} onPress={chooseWhole} />
                <Separator />
                <ReachRow icon="lock-keyhole" label={t('someFolders')} detail={folders ? t('folderCount', { count: folders.length }) : undefined} chosen={folders !== null} disabled={disabled} onPress={chooseFolders} />
            </Card>
        </View>
    )
}
