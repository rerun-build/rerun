import { ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { HomeSkeleton } from '@/components/home/HomeSkeleton'
import { AppText } from '@/components/ui/AppText'
import { GlassButton, GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import type { ThreadItem } from './general-threads'
import { ThreadPlaceChips, type PlaceChip } from './ThreadPlaceChips'
import { ThreadRow } from './ThreadRow'

// `threads`: those of the place picked already. `empty`: the coworker has no thread at all.
type ThreadsSheetViewProps = { name: string; threads: ThreadItem[]; loaded: boolean; empty: boolean; chips: PlaceChip[]; place: string; onPlaceChange: (place: string) => void; olderLeft: boolean; loadingOlder: boolean; onLoadOlder: () => void; onOpen: (threadId: string) => void; onNew: () => void; onClose: () => void }

export function ThreadsSheetView({ name, threads, loaded, empty, chips, place, onPlaceChange, olderLeft, loadingOlder, onLoadOlder, onOpen, onNew, onClose }: ThreadsSheetViewProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.threadsSheet')
    const tHeader = useTranslations('mobileChat.header')

    // A form sheet lays out its scroll view itself: the header lives inside it, or the list covers it.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl }}>
            <View collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
                <GlassButton symbol="x" label={t('close')} onPress={onClose} />
                <View style={{ flex: 1, alignItems: 'center' }}>
                    <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                        {t('title')}
                    </AppText>
                    {name.length > 0 && (
                        <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                            {name}
                        </AppText>
                    )}
                </View>
                <GlassButton symbol="plus" label={tHeader('newThread')} onPress={onNew} />
            </View>

            {!empty && (
                <View style={{ marginBottom: spacing.md }}>
                    <ThreadPlaceChips chips={chips} value={place} onChange={onPlaceChange} label={t('placesLabel')} />
                </View>
            )}

            {!loaded && threads.length === 0 && <HomeSkeleton rows={4} />}

            {loaded && threads.length === 0 && !empty && (
                <View style={{ alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {place === 'needs' ? t('emptyNeeds') : t('emptyPlace')}
                    </AppText>
                </View>
            )}

            {loaded && threads.length === 0 && empty && (
                <View style={{ alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                    <Icon name="messages-square" size={28} color={theme.mutedForeground} />
                    <AppText variant="headline">{t('emptyTitle')}</AppText>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t('emptyDescription')}
                    </AppText>
                </View>
            )}

            {threads.map(thread => (
                <ThreadRow key={thread.id} thread={thread} onOpen={onOpen} />
            ))}

            {olderLeft && (
                <View style={{ alignItems: 'center', paddingTop: spacing.lg, minHeight: GLASS_BUTTON_SIZE }}>
                    <PillButton label={t('showOlder')} variant="secondary" loading={loadingOlder} onPress={onLoadOlder} />
                </View>
            )}
        </ScrollView>
    )
}
