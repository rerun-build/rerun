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

import { threadGroups, type OriginChoice, type OriginEntry, type ThreadItem } from './general-threads'
import { ThreadOriginFilter } from './ThreadOriginFilter'
import { ThreadRow } from './ThreadRow'

// `threads`: those of the origin picked already, `origins` what the filter offers.
type ThreadsSheetViewProps = { name: string; threads: ThreadItem[]; loaded: boolean; origins: OriginEntry[]; origin: OriginChoice; onOriginChange: (origin: OriginChoice) => void; olderLeft: boolean; loadingOlder: boolean; onLoadOlder: () => void; onOpen: (threadId: string) => void; onNew: () => void; onClose: () => void }

export function ThreadsSheetView({ name, threads, loaded, origins, origin, onOriginChange, olderLeft, loadingOlder, onLoadOlder, onOpen, onNew, onClose }: ThreadsSheetViewProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.threadsSheet')
    const tHeader = useTranslations('mobileChat.header')
    const groups = threadGroups(threads)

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

            {origins.length > 1 && (
                <View style={{ marginBottom: spacing.md }}>
                    <ThreadOriginFilter origins={origins} value={origin} onChange={onOriginChange} />
                </View>
            )}

            {!loaded && threads.length === 0 && <HomeSkeleton rows={4} />}

            {loaded && threads.length === 0 && origin !== 'all' && (
                <View style={{ alignItems: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t('origins.empty')}
                    </AppText>
                </View>
            )}

            {loaded && threads.length === 0 && origin === 'all' && (
                <View style={{ alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                    <Icon name="messages-square" size={28} color={theme.mutedForeground} />
                    <AppText variant="headline">{t('emptyTitle')}</AppText>
                    <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                        {t('emptyDescription')}
                    </AppText>
                </View>
            )}

            {groups.map((group, index) => (
                <View key={group.key} style={{ marginTop: index === 0 ? 0 : spacing.md }}>
                    <AppText variant="footnote" tone="muted" medium maxFontSizeMultiplier={1.4} style={{ paddingHorizontal: spacing.xl, paddingVertical: spacing.sm }}>
                        {t(`sections.${group.key}`)}
                        <AppText variant="footnote" tone="muted">{`  ${group.threads.length}`}</AppText>
                    </AppText>
                    {group.threads.map(thread => (
                        <ThreadRow key={thread.id} thread={thread} onOpen={onOpen} />
                    ))}
                </View>
            ))}

            {olderLeft && (
                <View style={{ alignItems: 'center', paddingTop: spacing.lg, minHeight: GLASS_BUTTON_SIZE }}>
                    <PillButton label={t('showOlder')} variant="secondary" loading={loadingOlder} onPress={onLoadOlder} />
                </View>
            )}
        </ScrollView>
    )
}
