import { bestEffort } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { createBox, fetchBoard } from '@/api/board'
import { useCan } from '@/auth/AuthProvider'
import { useCaller } from '@/auth/useCaller'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { TextField } from '@/components/ui/TextField'
import { loadHub } from '@/data/hub-store'
import { boardKey } from '@/data/useBoard'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const NAME_MAX = 60
const TILE = 88

// A new Box from its name alone; it opens empty, ready for its first coworker. The Home lists it, empty,
// once it groups by Box: on its own from the second Box, unless the person chose one list in Preferences.
export default function NewBox() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileHome.boxes.create')
    const tCommon = useTranslations('mobileCommon')
    const tAccess = useTranslations('mobileCoworker.access')
    const allowed = useCan('boxes.create')
    const [name, setName] = useState('')
    const [creating, setCreating] = useState(false)
    const trimmed = name.trim()
    const caller = useCaller()

    // The Box opens once the board has it, empty, its button to add a coworker first in line.
    const create = async () => {
        if (!caller || !allowed || !trimmed || creating) return
        setCreating(true)
        try {
            const box = await createBox(caller, trimmed)
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            // A board that cannot be read again leaves the Box screen empty until its next read, never the Box uncreated.
            const reload = loadHub(boardKey(caller.workspaceId), () => fetchBoard(caller), undefined, { again: true })
            bestEffort(reload, 'mobile.newBox.reloadBoard')
            await Promise.allSettled([reload])
            router.replace({ pathname: '/box/[id]', params: { id: box.id } })
        } catch (err) {
            setCreating(false)
            Alert.alert(t('failed'), err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))
        }
    }

    return (
        <>
            <ScrollView style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.xl }}>
                <SheetHeader title={t('title')} onClose={() => router.back()} />

                <View style={{ alignItems: 'center', gap: spacing.md }}>
                    <View style={{ width: TILE, height: TILE, alignItems: 'center', justifyContent: 'center', borderRadius: radius.xl, borderCurve: 'continuous', borderWidth: 1.5, borderStyle: 'dashed', borderColor: trimmed ? theme.foreground : theme.border }}>
                        {trimmed ? (
                            <AppText variant="largeTitle" numberOfLines={1}>
                                {trimmed.slice(0, 1).toUpperCase()}
                            </AppText>
                        ) : (
                            <Icon name="plus" size={22} color={theme.mutedForeground} />
                        )}
                    </View>
                    <AppText variant="title" style={{ textAlign: 'center' }}>
                        {t('stage')}
                    </AppText>
                </View>

                <View style={{ gap: spacing.sm }}>
                    <TextField id="box-name" label={t('nameLabel')} value={name} onChangeText={setName} placeholder={t('placeholder')} maxLength={NAME_MAX} autoFocus onSubmit={() => void create()} />
                    <AppText variant="footnote" tone="muted">
                        {t('hint')}
                    </AppText>
                </View>

                {!allowed && (
                    <AppText variant="footnote" tone="muted" style={{ textAlign: 'center' }}>
                        {tAccess('role')}
                    </AppText>
                )}
                <PillButton label={t('submit')} onPress={() => void create()} loading={creating} disabled={!allowed || !trimmed} />
            </ScrollView>
            <SheetChrome />
        </>
    )
}
