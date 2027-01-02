import { isScheduledSource, type ThreadActivity } from '@rerun/contracts'
import { formatContact } from '@rerun/i18n/format'
import { memo, useId } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Mask, Path, Pattern, Rect, Stop } from 'react-native-svg'
import { useLocale, useTranslations } from 'use-intl'

import { minutesSince } from '@/components/home/board'
import { AppText } from '@/components/ui/AppText'
import { Badge, TONES } from '@/components/ui/Badge'
import { Icon } from '@/components/ui/Icon'
import { LiveActivity, useLivePhase } from '@/components/ui/LiveActivity'
import { useTimeAgo } from '@/lib/time'
import { noteRender } from '@/perf/renders'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing, withAlpha } from '@/theme/tokens'

import { threadStateOf, type ThreadItem } from './general-threads'
import { LIVE_CARD_HEIGHT, LiveBackdrop, LiveFace, type ThreadCoworker } from './LiveThread'
import { useRowHeight } from './row-fold'

const STATE_BADGE_TONE = { needs: 'brand', error: 'red' } as const

const ROW_HEIGHT = 40
const CONNECTOR_INSET = 14

export const isAutomated = (thread: ThreadItem) => isScheduledSource(thread.source)

// What stands in for the opening message when the hub never saw one: a run the engine started, a
// coworker's request, or a thread older than the column that keeps it.
function genericOpener(thread: ThreadItem, locale: string, t: ReturnType<typeof useTranslations<'mobileChat.threadBranch.opener'>>): string {
    if (thread.source === 'schedule') return t('schedule', { name: thread.automationName ?? thread.title })
    if (thread.source === 'trigger') return t('trigger', { name: formatContact(thread.automationName ?? thread.title, locale) })
    if (thread.source === 'agent' || thread.source === 'delegate') return thread.originAgentName ? t('askedBy', { name: thread.originAgentName }) : t('askedByUnknown')
    return t('started')
}

// The web's `Stripes fade="right"` turned half a turn: the hatch is strongest at the chevron and
// fades toward the title.
function Hatch() {
    const theme = useTheme()
    const id = useId().replace(/[^a-zA-Z0-9]/g, '')
    return (
        <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
            <Defs>
                <Pattern id={`${id}h`} width={6} height={6} patternUnits="userSpaceOnUse">
                    <Path d="M-1 1 L1 -1 M0 6 L6 0 M5 7 L7 5" stroke={withAlpha(theme.foreground, 0.1)} strokeWidth={1} />
                </Pattern>
                <LinearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="0">
                    <Stop offset={0} stopColor="#ffffff" stopOpacity={0} />
                    <Stop offset={1} stopColor="#ffffff" stopOpacity={1} />
                </LinearGradient>
                <Mask id={`${id}m`}>
                    <Rect width="100%" height="100%" fill={`url(#${id}f)`} />
                </Mask>
            </Defs>
            <Rect width="100%" height="100%" fill={`url(#${id}h)`} mask={`url(#${id}m)`} />
        </Svg>
    )
}

// `coworker`: whose thread it is, drawn at work on it. `activity`: what it does right now, when known.
type ThreadBranchProps = { thread: ThreadItem; onOpen: (threadId: string) => void; coworker: ThreadCoworker; activity?: ThreadActivity }

// The list of conversations is read again at every run of the coworker, with new objects for the same
// threads: a row redraws when what it shows changes, not when the list or the messages around it do.
const sameThread = (previous: ThreadBranchProps, next: ThreadBranchProps) =>
    previous.onOpen === next.onOpen && previous.coworker.id === next.coworker.id && previous.activity?.act === next.activity?.act && previous.activity?.label === next.activity?.label && (Object.keys(next.thread) as (keyof ThreadItem)[]).every(key => previous.thread[key] === next.thread[key]) && Object.keys(previous.thread).length === Object.keys(next.thread).length

/**
 * A thread in General, as the web's `ThreadBranch`: the message it opened with in a small bubble,
 * and under it the thread's row, joined by a curve whose tone says where the thread stands. The row
 * is hatched rather than filled, so it never reads as one more bubble; a tap opens the thread.
 */
export const ThreadBranch = memo(function ThreadBranch({ thread, onOpen, coworker, activity }: ThreadBranchProps) {
    noteRender('ThreadBranch')
    const theme = useTheme()
    const t = useTranslations('mobileChat.threadBranch')
    const tOpener = useTranslations('mobileChat.threadBranch.opener')
    const tPhase = useTranslations('mobileChat.runPhase')
    const locale = useLocale()
    const timeAgo = useTimeAgo()
    const state = threadStateOf(thread.status)
    const badge = state === 'needs' || state === 'error' ? { label: t(state), tone: STATE_BADGE_TONE[state] } : null
    const opener = thread.firstMessage?.trim() || genericOpener(thread, locale, tOpener)
    const branchTone = { live: withAlpha(theme.brandText, 0.7), needs: withAlpha(TONES.brand[theme.scheme], 0.7), error: withAlpha(TONES.red[theme.scheme], 0.7), done: theme.border }[state]
    const titleColor = thread.outcome === 'failed' ? theme.destructive : thread.outcome === 'nothing' ? theme.mutedForeground : theme.foreground
    const running = state === 'live'
    const corner = running ? radius.md + 2 : radius.sm + 2
    const phase = useLivePhase(thread.id, running)
    const doing = activity ?? { act: 'working', label: tPhase('working') }
    const rowHeight = useRowHeight(running ? LIVE_CARD_HEIGHT : ROW_HEIGHT)
    const title = (
        <AppText variant="callout" medium numberOfLines={1} style={{ flexShrink: 1, color: titleColor }}>
            {formatContact(thread.title, locale)}
        </AppText>
    )
    return (
        <View style={{ gap: spacing.sm }}>
            <View style={{ alignSelf: 'flex-start', maxWidth: '100%', borderRadius: radius.lg, borderBottomLeftRadius: 6, backgroundColor: theme.muted, paddingHorizontal: spacing.md, paddingVertical: 6 }}>
                <AppText variant="footnote" numberOfLines={2} style={[{ color: withAlpha(theme.foreground, 0.8), paddingRight: 2 }, !thread.firstMessage && { color: theme.mutedForeground, fontFamily: fonts.italic }]}>
                    {opener}
                </AppText>
            </View>
            <Animated.View style={[{ paddingLeft: CONNECTOR_INSET * 2 }, rowHeight]}>
                <View pointerEvents="none" style={{ position: 'absolute', top: -spacing.sm, left: CONNECTOR_INSET, width: 12, height: spacing.sm + ROW_HEIGHT / 2, borderLeftWidth: 1, borderBottomWidth: 1, borderBottomLeftRadius: 6, borderColor: branchTone }} />
                <Pressable
                    onPress={() => onOpen(thread.id)}
                    accessibilityRole="button"
                    accessibilityLabel={t('open', { title: thread.title })}
                    style={({ pressed }) => ({ alignSelf: running ? 'stretch' : 'flex-start', maxWidth: '100%', height: '100%', flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: corner, borderWidth: 1, borderColor: theme.border, overflow: running ? 'visible' : 'hidden', opacity: pressed ? 0.6 : 1 })}>
                    {!running && <Hatch />}
                    {phase !== null && <LiveBackdrop phase={phase} radius={corner} />}
                    {running && phase !== null && <LiveFace coworker={coworker} act={doing.act} phase={phase} />}
                    {isAutomated(thread) && <Icon name={thread.source === 'trigger' ? 'webhook' : 'calendar-clock'} size={13} color={theme.mutedForeground} />}
                    {running ? (
                        <View style={{ flex: 1, gap: 1 }}>
                            {title}
                            {phase !== null && <LiveActivity activity={doing} phase={phase} />}
                        </View>
                    ) : (
                        title
                    )}
                    {badge && (
                        <View>
                            <Badge size="xs" tone={badge.tone} label={badge.label} />
                        </View>
                    )}
                    <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                        {timeAgo(minutesSince(thread.createdAt) ?? 0)}
                    </AppText>
                    <Icon name="chevron-right" size={11} bold color={theme.mutedForeground} />
                </Pressable>
            </Animated.View>
        </View>
    )
}, sameThread)
