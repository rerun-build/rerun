import { foldText, type ThreadRoutine } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { minutesSince } from '@/components/home/board'
import { StateChip } from '@/components/home/StateChip'
import { AppText } from '@/components/ui/AppText'
import { BOTTOM_SEARCH_HEIGHT, BottomSearchBar } from '@/components/ui/BottomSearchBar'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { Skeleton } from '@/components/ui/Skeleton'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { UnreadDot } from '@/components/ui/UnreadDot'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { ConversationLongPress, type ConversationActions } from './ConversationLongPress'
import { FolderSection } from './ThreadFolders'
import { MarkAllReadLine, type MarkAllReadProps } from './MarkAllRead'
import { byDate, handedByCoworker, matching, startedByPerson, type DateSection, type PanelFilter } from './conversation-panel'
import { threadStateOf, type ThreadItem } from './general-threads'
import { isAutomated } from './ThreadBranch'

export type ThreadsPanelProps = {
    title: string
    // Under the title: the coworker the conversations are with.
    caption?: string
    threads: ThreadItem[]
    routines: ThreadRoutine[]
    currentId: string | null
    onOpen: (threadId: string) => void
    onNew: () => void
    // Pushes the runs of a routine over the list.
    onOpenRoutine: (routine: ThreadRoutine) => void
    // Pushes a folder over the list; the folders come with `actions.folders`.
    onOpenFolder?: (folderId: string) => void
    actions: ConversationActions
    // The conversations further back, read a page at a time from the end of the list.
    olderLeft: boolean
    loadingOlder: boolean
    onLoadOlder: () => void
    // The conversations the hub finds by name, past those the list holds.
    search?: (query: string) => Promise<ThreadItem[]>
    // What waits on the person, automatic conversations included, and setting it aside.
    markAllRead?: MarkAllReadProps
    now?: Date
}

const SEARCH_DELAY_MS = 250

// What the hub finds for the words typed, once they have rested a moment; those the list already holds
// are left to it.
function useFoundElsewhere(query: string, held: readonly ThreadItem[], search: ThreadsPanelProps['search']): ThreadItem[] {
    const [found, setFound] = useState<{ query: string; threads: ThreadItem[] }>({ query: '', threads: [] })
    const wanted = query.trim()
    useEffect(() => {
        if (!search || !wanted) return
        let current = true
        const timer = setTimeout(() => {
            search(wanted).then(
                threads => current && setFound({ query: wanted, threads }),
                () => {}
            )
        }, SEARCH_DELAY_MS)
        return () => {
            current = false
            clearTimeout(timer)
        }
    }, [search, wanted])
    if (found.query !== wanted) return []
    const known = new Set(held.map(thread => thread.id))
    return found.threads.filter(thread => !known.has(thread.id))
}

export function ThreadsPanel({ title, caption, threads, routines, currentId, onOpen, onNew, onOpenRoutine, onOpenFolder, actions, olderLeft, loadingOlder, onLoadOlder, search, markAllRead, now = new Date() }: ThreadsPanelProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.panel')
    const [filter, setFilter] = useState<PanelFilter>('all')
    const [query, setQuery] = useState('')
    const searching = query.trim().length > 0
    const folders = actions.folders
    const empty = threads.length === 0 && routines.length === 0 && !folders?.folders.length
    const row = (thread: ThreadItem, withTime: boolean) => <PanelRow key={thread.id} thread={thread} current={thread.id === currentId} withTime={withTime} query={query} onOpen={onOpen} actions={actions} />
    const elsewhere = useFoundElsewhere(query, threads, search)
    // Under Automatic, older pages only bring more of what other coworkers handed over: a routine reads
    // its own runs.
    const showsOlder = olderLeft && (filter !== 'automatic' || threads.some(handedByCoworker))

    const found = [...matching(threads, query), ...elsewhere]
    const shown = filter === 'chats' ? threads.filter(startedByPerson) : threads.filter(thread => !isAutomated(thread))

    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + BOTTOM_SEARCH_HEIGHT + spacing.xl }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
                    <View style={{ flex: 1 }}>
                        <AppText numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.medium, fontSize: 20, lineHeight: 26, color: theme.foreground }}>
                            {title}
                        </AppText>
                        {caption ? (
                            <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                                {caption}
                            </AppText>
                        ) : null}
                    </View>
                    <GlassButton symbol="plus" label={t('new')} onPress={onNew} />
                </View>

                {empty ? (
                    <View style={{ alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                        <Icon name="messages-square" size={28} color={theme.mutedForeground} />
                        <AppText variant="headline" style={{ textAlign: 'center' }}>
                            {t('emptyTitle')}
                        </AppText>
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {t('emptyDescription')}
                        </AppText>
                        <View style={{ marginTop: spacing.md }}>
                            <PillButton label={t('new')} onPress={onNew} />
                        </View>
                    </View>
                ) : searching ? (
                    <View>
                        <SectionLabel text={t('results', { count: found.length })} />
                        {found.map(thread => row(thread, true))}
                        {found.length === 0 && (
                            <View style={{ alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.lg }}>
                                <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                                    {t('noMatch', { query: query.trim() })}
                                </AppText>
                                <PillButton label={t('new')} variant="secondary" onPress={onNew} />
                            </View>
                        )}
                    </View>
                ) : (
                    <View>
                        <View style={{ paddingHorizontal: spacing.lg, marginBottom: spacing.sm }}>
                            <SegmentedControl
                                options={[
                                    { value: 'all', label: t('filters.all') },
                                    { value: 'chats', label: t('filters.chats') },
                                    { value: 'automatic', label: t('filters.automatic') },
                                ]}
                                value={filter}
                                onChange={setFilter}
                            />
                        </View>
                        {markAllRead && <MarkAllReadLine {...markAllRead} />}
                        {filter !== 'automatic' &&
                            byDate(shown, now).map(({ section, threads: inSection }) => (
                                <View key={section}>
                                    <SectionLabel text={t(`sections.${section satisfies DateSection}`)} />
                                    {inSection.map(thread => row(thread, false))}
                                </View>
                            ))}
                        {filter !== 'chats' && routines.length > 0 && (
                            <View>
                                <SectionLabel text={t('sections.routines')} />
                                {routines.map(item => (
                                    <RoutineRow key={`${item.source}:${item.name}`} routine={item} onOpen={() => onOpenRoutine(item)} />
                                ))}
                            </View>
                        )}
                        {filter === 'all' && folders && onOpenFolder && <FolderSection actions={folders} onOpen={onOpenFolder} label={text => <SectionLabel text={text} />} />}
                        {filter === 'automatic' && threads.some(handedByCoworker) && (
                            <View>
                                <SectionLabel text={t('sections.fromCoworkers')} />
                                {threads.filter(handedByCoworker).map(thread => row(thread, true))}
                            </View>
                        )}
                        {showsOlder && <ShowOlder loading={loadingOlder} onPress={onLoadOlder} />}
                    </View>
                )}
            </ScrollView>
            {!empty && <EdgeFade edge="bottom" height={insets.bottom + BOTTOM_SEARCH_HEIGHT + spacing.xl} />}
            {!empty && <BottomSearchBar value={query} onChangeText={setQuery} placeholder={t('search')} />}
        </View>
    )
}

export function SectionLabel({ text }: { text: string }) {
    return (
        <AppText variant="caption" tone="muted" medium maxFontSizeMultiplier={1.4} style={{ paddingHorizontal: spacing.lg + spacing.sm, paddingTop: spacing.lg, paddingBottom: spacing.xs }}>
            {text}
        </AppText>
    )
}

type PanelRowProps = { thread: ThreadItem; current: boolean; withTime: boolean; query: string; onOpen: (threadId: string) => void; actions: ConversationActions }

// A conversation of the panel. A tap opens it, a long press offers what can be done to it.
export function PanelRow({ thread, current, withTime, query, onOpen, actions }: PanelRowProps) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.panel')
    const locale = useLocale()
    const timeAgo = useTimeAgo()
    const state = threadStateOf(thread.status)
    const waiting = state === 'needs' || state === 'error'
    const unseen = state === 'done' && !!thread.unseen
    const from = handedByCoworker(thread) ? thread.originAgentName : null
    const fromId = handedByCoworker(thread) ? thread.originAgentId : null
    const label = from ? t('handedBy', { title: thread.title, from }) : thread.title
    const time = timeAgo(minutesSince(thread.updatedAt) ?? 0)

    const trailing = (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
            {withTime && state !== 'live' && (
                <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                    {time}
                </AppText>
            )}
            {state === 'live' && <ActivityIndicator size="small" color={theme.mutedForeground} accessibilityLabel={t('running')} style={{ transform: [{ scale: 0.8 }] }} />}
            {state === 'needs' && <StateChip state="waiting" count={0} agentId={thread.id} />}
            {state === 'error' && <View accessibilityLabel={t('waiting')} style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: theme.destructive }} />}
            {unseen && <UnreadDot />}
            {fromId && <AgentBuddy agentId={fromId} size={28} animated={false} />}
        </View>
    )

    const body = (
        <View style={{ marginHorizontal: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: 11, minHeight: 44, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: current ? theme.muted : 'transparent', flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <AppText numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ flex: 1, fontFamily: waiting || unseen ? fonts.semibold : fonts.regular, fontSize: 17, lineHeight: 22, color: thread.outcome === 'failed' ? theme.destructive : theme.foreground }}>
                <Highlighted text={formatContact(thread.title, locale)} query={query} />
            </AppText>
            {trailing}
        </View>
    )

    return (
        <ConversationLongPress threadId={thread.id} title={thread.title} label={label} unseen={!!thread.unseen} onOpen={onOpen} actions={actions}>
            {body}
        </ConversationLongPress>
    )
}

// The part of a title the search found, in bold brand text, accents and case aside as the search reads it.
function Highlighted({ text, query }: { text: string; query: string }) {
    const theme = useTheme()
    const wanted = foldText(query.trim())
    const at = wanted && foldText(text).length === text.length ? foldText(text).indexOf(wanted) : -1
    if (at < 0) return <>{text}</>
    return (
        <>
            {text.slice(0, at)}
            <AppText style={{ fontFamily: fonts.semibold, color: theme.brandText }}>{text.slice(at, at + wanted.length)}</AppText>
            {text.slice(at + wanted.length)}
        </>
    )
}

function RoutineRow({ routine, onOpen }: { routine: ThreadRoutine; onOpen: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.panel')
    return (
        <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={routine.name} style={({ pressed }) => ({ marginHorizontal: spacing.sm, paddingHorizontal: spacing.md, minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <Icon name={routine.source === 'trigger' ? 'zap' : 'calendar-clock'} size={18} color={theme.mutedForeground} />
            <AppText numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ flex: 1, fontFamily: fonts.regular, fontSize: 17, lineHeight: 22, color: routine.lastFailed ? theme.destructive : theme.foreground }}>
                {routine.name}
            </AppText>
            <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                {t('runs', { count: routine.runs })}
            </AppText>
            <Icon name="chevron-right" size={14} color={theme.mutedForeground} />
        </Pressable>
    )
}

export function ShowOlder({ loading, onPress }: { loading: boolean; onPress: () => void }) {
    const t = useTranslations('mobileChat.panel')
    return (
        <View style={{ alignItems: 'center', paddingTop: spacing.lg }}>
            <PillButton label={t('showOlder')} variant="secondary" loading={loading} onPress={onPress} />
        </View>
    )
}

type RoutineViewProps = {
    routine: ThreadRoutine
    // Its runs read so far, newest first; `settled` false while the first page is on its way.
    threads: ThreadItem[]
    settled: boolean
    olderLeft: boolean
    loadingOlder: boolean
    onLoadOlder: () => void
    currentId: string | null
    onOpen: (threadId: string) => void
    actions: ConversationActions
    onBack: () => void
    now?: Date
}

// The runs of one routine, pushed over the list, read from the hub a page at a time.
export function RoutineView({ routine, threads, settled, olderLeft, loadingOlder, onLoadOlder, currentId, onOpen, actions, onBack, now = new Date() }: RoutineViewProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.panel')
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.xl }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.sm }}>
                    <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />
                    <View style={{ flex: 1 }}>
                        <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                            {routine.name}
                        </AppText>
                        <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                            {t('runs', { count: routine.runs })}
                        </AppText>
                    </View>
                </View>
                {!settled && threads.length === 0 ? (
                    <View style={{ gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg }}>
                        {[0, 1, 2, 3].map(index => (
                            <Skeleton key={index} style={{ height: 44, borderRadius: radius.md }} />
                        ))}
                    </View>
                ) : (
                    byDate(threads, now).map(({ section, threads: inSection }) => (
                        <View key={section}>
                            <SectionLabel text={t(`sections.${section}`)} />
                            {inSection.map(thread => (
                                <PanelRow key={thread.id} thread={thread} current={thread.id === currentId} withTime query="" onOpen={onOpen} actions={actions} />
                            ))}
                        </View>
                    ))
                )}
                {olderLeft && settled && <ShowOlder loading={loadingOlder} onPress={onLoadOlder} />}
            </ScrollView>
        </View>
    )
}
