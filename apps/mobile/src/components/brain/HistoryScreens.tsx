import { parseBrainAuthor } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBrainPage, fetchBrainRevision, restoreBrainRevision } from '@/api/brain'
import { BRAIN, BrainHeader, BrainScroll, EmptyState, LargeTitle } from '@/components/brain/BrainParts'
import { RowsSkeleton } from '@/components/brain/BrainScreen'
import { authorLabel } from '@/components/brain/PageScreen'
import { useCaller } from '@/auth/useCaller'
import { refreshBrain, useBrain, useBrainRead } from '@/components/brain/useBrain'
import { Markdown } from '@/components/chat/Markdown'
import { AppText } from '@/components/ui/AppText'
import { PillButton } from '@/components/ui/PillButton'
import { minutesSince } from '@/components/home/board'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// Every version of a page, the latest first; a tap opens one.
export function HistoryScreen({ slug }: { slug: string }) {
    const t = useTranslations('mobileBrain')
    const theme = useTheme()
    const timeAgo = useTimeAgo()
    const read = useBrainRead(`page:${slug}`, caller => fetchBrainPage(caller, slug))
    const revisions = read.value ? [...read.value.revisions].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : null
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={t('history.title')} icon="history" />
                {!revisions && <RowsSkeleton />}
                {revisions?.length === 0 && <EmptyState icon="history" title={t('history.empty')} />}
                {revisions?.map((revision, index) => (
                    <Pressable key={revision.id} onPress={() => router.push({ pathname: '/brain/history/[slug]/[revisionId]', params: { slug, revisionId: revision.id } })} accessibilityRole="button" style={({ pressed }) => ({ paddingHorizontal: BRAIN.gutter, paddingVertical: spacing.md, gap: 2, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                        <AppText variant="body" medium={index === 0}>
                            {index === 0 ? t('history.current') : timeAgo(minutesSince(revision.createdAt) ?? 0)}
                        </AppText>
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {authorLabel(parseBrainAuthor(revision.author), t)}
                        </AppText>
                    </Pressable>
                ))}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}

// An older version of a page, read as it was; Restore puts it back as the page.
export function VersionScreen({ slug, revisionId }: { slug: string; revisionId: string }) {
    const t = useTranslations('mobileBrain.history')
    const tBrain = useTranslations('mobileBrain')
    const tCommon = useTranslations('mobileCommon')
    const caller = useCaller()
    const brain = useBrain()
    const version = useBrainRead(`revision:${slug}:${revisionId}`, current => fetchBrainRevision(current, slug, revisionId))
    const [busy, setBusy] = useState(false)
    const restore = () =>
        Alert.alert(t('restoreTitle'), undefined, [
            { text: t('cancel'), style: 'cancel' },
            {
                text: t('restore'),
                onPress: async () => {
                    if (!caller) return
                    setBusy(true)
                    try {
                        await restoreBrainRevision(caller, slug, revisionId)
                        await refreshBrain(caller, `page:${slug}`, current => fetchBrainPage(current, slug))
                    } catch {
                        return Alert.alert(tCommon('errors.generic'))
                    } finally {
                        setBusy(false)
                    }
                    void brain.reload()
                    router.dismissTo({ pathname: '/brain/page/[slug]', params: { slug } })
                },
            },
        ])
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                {!version.value ? (
                    version.failed ? <EmptyState icon="history" title={tBrain('loadFailed')} /> : <RowsSkeleton />
                ) : (
                    <View style={{ paddingHorizontal: BRAIN.gutter, gap: spacing.lg }}>
                        <AppText variant="largeTitle">{version.value.revision.title}</AppText>
                        <Markdown text={version.value.content} />
                    </View>
                )}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} trailing={version.value ? <PillButton label={t('restore')} variant="secondary" loading={busy} onPress={restore} /> : undefined} />
        </View>
    )
}
