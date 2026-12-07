import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { minutesSince } from '@/components/home/board'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Icon } from '@/components/ui/Icon'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { brand, radius, spacing } from '@/theme/tokens'

import { threadStateOf, type ThreadItem } from './general-threads'
import { genericOpener, isAutomated, STATE_BADGE_TONE } from './ThreadBranch'

const LEAD = 20

// A thread in the Threads sheet: what it is about, where it stands, and how it started.
export function ThreadRow({ thread, onOpen }: { thread: ThreadItem; onOpen: (threadId: string) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.threadBranch')
    const tOpener = useTranslations('mobileChat.threadBranch.opener')
    const timeAgo = useTimeAgo()
    const state = threadStateOf(thread.status)
    const badge = state === 'needs' || state === 'error' ? { label: t(state), tone: STATE_BADGE_TONE[state] } : null
    const detail = thread.firstMessage?.trim() || genericOpener(thread, tOpener)
    const live = theme.scheme === 'dark' ? brand.soft : brand.base
    return (
        <Pressable onPress={() => onOpen(thread.id)} accessibilityRole="button" accessibilityLabel={t('open', { title: thread.title })} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, marginHorizontal: spacing.sm, paddingHorizontal: spacing.md, paddingVertical: spacing.sm + 2, borderRadius: radius.md, backgroundColor: pressed ? theme.muted : 'transparent' })}>
            <View style={{ width: LEAD, height: 20, alignItems: 'center', justifyContent: 'center' }}>
                {state === 'live' ? <View accessibilityLabel={t('running')} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: live }} /> : <Icon name={isAutomated(thread) ? (thread.source === 'trigger' ? 'webhook' : 'calendar-clock') : 'messages-square'} size={15} color={theme.mutedForeground} />}
            </View>
            <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <AppText variant="callout" medium numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ flexShrink: 1, color: thread.outcome === 'failed' ? theme.destructive : theme.foreground }}>
                        {thread.title}
                    </AppText>
                    {badge && <Badge size="xs" tone={badge.tone} label={badge.label} />}
                    <View style={{ flex: 1 }} />
                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                        {timeAgo(minutesSince(thread.createdAt) ?? 0)}
                    </AppText>
                </View>
                <AppText variant="footnote" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.4}>
                    {detail}
                </AppText>
            </View>
        </Pressable>
    )
}
