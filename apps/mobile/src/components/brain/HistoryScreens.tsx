import { heldBrainSkillRevision, parseBrainAuthor, type BrainSkillRevision } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState, type ReactNode } from 'react'
import { Alert, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { fetchBrainPage, fetchBrainRevision, fetchBrainSkillRevision, fetchBrainSkillRevisions, fetchBrainSkills, restoreBrainRevision, restoreBrainSkillRevision } from '@/api/brain'
import { BRAIN, BrainHeader, BrainScroll, Chip, EmptyState, LargeTitle } from '@/components/brain/BrainParts'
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

// One version in a list of versions: when, who, and a word when it is not an ordinary change.
function VersionRow({ title, current, byline, badge, onPress }: { title: string; current: boolean; byline: string; badge?: ReactNode; onPress: () => void }) {
    const theme = useTheme()
    return (
        <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => ({ paddingHorizontal: BRAIN.gutter, paddingVertical: spacing.md, gap: 2, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <AppText variant="body" medium={current}>
                    {title}
                </AppText>
                {badge}
            </View>
            <AppText variant="footnote" tone="muted" numberOfLines={1}>
                {byline}
            </AppText>
        </Pressable>
    )
}

// Every version of a page, the latest first; a tap opens one.
export function HistoryScreen({ slug }: { slug: string }) {
    const t = useTranslations('mobileBrain')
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
                    <VersionRow
                        key={revision.id}
                        title={index === 0 ? t('history.current') : timeAgo(minutesSince(revision.createdAt) ?? 0)}
                        current={index === 0}
                        byline={authorLabel(parseBrainAuthor(revision.author), t)}
                        onPress={() => router.push({ pathname: '/brain/history/[slug]/[revisionId]', params: { slug, revisionId: revision.id } })}
                    />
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

// Every version of a skill of the Brain, the latest first, the changes undone because they were made
// outside the Brain among them.
export function SkillHistoryScreen({ slug }: { slug: string }) {
    const t = useTranslations('mobileBrain')
    const timeAgo = useTimeAgo()
    const read = useBrainRead(`skill-revisions:${slug}`, caller => fetchBrainSkillRevisions(caller, slug))
    const held = read.value ? heldBrainSkillRevision(read.value) : null
    const byline = (revision: BrainSkillRevision) => (revision.author ? authorLabel(parseBrainAuthor(revision.author), t) : t('history.outside'))
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={t('history.title')} icon="history" />
                {!read.value && (read.failed ? <EmptyState icon="history" title={t('loadFailed')} /> : <RowsSkeleton />)}
                {read.value?.length === 0 && <EmptyState icon="history" title={t('history.empty')} />}
                {read.value?.map(revision => (
                    <VersionRow
                        key={revision.id}
                        title={revision.id === held?.id ? t('history.current') : timeAgo(minutesSince(revision.createdAt) ?? 0)}
                        current={revision.id === held?.id}
                        byline={byline(revision)}
                        badge={revision.kind === 'outside' ? <Chip label={t('history.undone')} /> : undefined}
                        onPress={() => router.push({ pathname: '/brain/skill-history/[slug]/[revisionId]', params: { slug, revisionId: revision.id } })}
                    />
                ))}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}

// A version of a skill, read as it was; Restore puts it back, unless the skill changed since.
export function SkillVersionScreen({ slug, revisionId }: { slug: string; revisionId: string }) {
    const t = useTranslations('mobileBrain.history')
    const tBrain = useTranslations('mobileBrain')
    const tCommon = useTranslations('mobileCommon')
    const caller = useCaller()
    const brain = useBrain()
    const revisions = useBrainRead(`skill-revisions:${slug}`, current => fetchBrainSkillRevisions(current, slug))
    const version = useBrainRead(`skill-revision:${slug}:${revisionId}`, current => fetchBrainSkillRevision(current, slug, revisionId))
    const held = revisions.value ? heldBrainSkillRevision(revisions.value) : null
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
                        await restoreBrainSkillRevision(caller, slug, revisionId, held?.hash)
                        await refreshBrain(caller, 'skills', fetchBrainSkills)
                        void refreshBrain(caller, `skill-revisions:${slug}`, current => fetchBrainSkillRevisions(current, slug))
                    } catch {
                        return Alert.alert(tCommon('errors.generic'))
                    } finally {
                        setBusy(false)
                    }
                    void brain.reload()
                    router.dismissTo({ pathname: '/brain/skill/[slug]', params: { slug } })
                },
            },
        ])
    const restorable = version.value?.restorable === true && held !== null && revisionId !== held.id
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                {!version.value ? (
                    version.failed ? <EmptyState icon="history" title={tBrain('loadFailed')} /> : <RowsSkeleton />
                ) : !version.value.restorable ? (
                    <EmptyState icon="layers" title={t('removed')} />
                ) : (
                    <View style={{ paddingHorizontal: BRAIN.gutter, gap: spacing.lg }}>
                        {version.value.description ? (
                            <AppText variant="callout" tone="muted">
                                {version.value.description}
                            </AppText>
                        ) : null}
                        {version.value.files.length > 0 && (
                            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                                {version.value.files.map(file => (
                                    <Chip key={file} label={file} />
                                ))}
                            </View>
                        )}
                        <Markdown text={version.value.body} />
                    </View>
                )}
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} trailing={restorable ? <PillButton label={t('restore')} variant="secondary" loading={busy} onPress={restore} /> : undefined} />
        </View>
    )
}
