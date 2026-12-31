import { agentKindOfEngineId, conversationAgentStatus, conversationState, pinnedConversationIds, withPinned, type Conversation } from '@rerun/contracts'
import { groupByDay } from '@rerun/i18n/format'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { minutesSince } from '@/components/home/board'
import { CoworkerRowContent, HOME_GUTTER, ROW_LINE } from '@/components/home/CoworkerRow'
import { pinnableOf, useConversationMenu } from '@/components/home/HomeConversationMenu'
import { HomePinnedConversations } from '@/components/home/HomePinnedConversations'
import { HomeSkeleton } from '@/components/home/HomeSkeleton'
import { useStateLabel } from '@/components/home/StateChip'
import { usePaneInsets, usePaneSize } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { LongPressMenu } from '@/components/ui/NativeMenu'
import { PillButton } from '@/components/ui/PillButton'
import type { WorkspaceConversationList } from '@/data/useWorkspaceConversations'
import { useTimeFormat } from '@/lib/time'
import { layoutTransition as layout } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

type HomeConversationsProps = {
    list: WorkspaceConversationList
    // The name of each coworker of the Home, and of the Chief of Staff.
    nameOf: (agentId: string) => string
    isOpen: (conversation: Conversation) => boolean
    onOpen: (conversation: Conversation) => void
    // Archived from here: the one open beside the list leaves the screen.
    onArchived: (conversation: Conversation) => void
    // The machine is away: every coworker sleeps, whatever its conversations last said.
    asleep: boolean
}

// The Home's list when it shows conversations rather than coworkers, as the web's Classic view does: by
// day, each row named by its conversation, then whose it is.
export function HomeConversations({ list, nameOf, isOpen, onOpen, onArchived, asleep }: HomeConversationsProps) {
    const t = useTranslations('mobileHome.conversations')
    const time = useTimeFormat()
    const listed = list.state === 'ready' ? list.conversations : []
    const pinnedIds = pinnedConversationIds((list.state === 'ready' && list.pins) || [], listed.flatMap(conversation => pinnableOf(conversation) ?? []))
    const menuOf = useConversationMenu({
        list,
        pinnedIds,
        onArchived: id => {
            const archived = listed.find(conversation => conversation.id === id)
            if (archived) onArchived(archived)
        },
    })
    if (list.state === 'loading') return <HomeSkeleton />
    if (list.state === 'error')
        return (
            <View style={{ alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: HOME_GUTTER, paddingTop: spacing.lg }}>
                <AppText variant="callout" tone="muted">
                    {t('loadFailed')}
                </AppText>
                <PillButton label={t('retry')} variant="secondary" onPress={list.reload} />
            </View>
        )
    if (list.state !== 'ready') return null
    if (list.conversations.length === 0)
        return (
            <AppText variant="callout" tone="muted" style={{ paddingHorizontal: HOME_GUTTER, paddingTop: spacing.lg }}>
                {t('empty')}
            </AppText>
        )
    const { pinned, others } = withPinned(
        listed.flatMap(conversation => (conversation.id ? { ...conversation, id: conversation.id } : [])),
        pinnedIds
    )
    const coworkerOf = ({ agentId, status }: Conversation): Coworker => ({ id: agentId, kind: agentKindOfEngineId(agentId), name: nameOf(agentId), status: asleep ? 'offline' : conversationAgentStatus(status) })
    return (
        <>
            {pinned.length > 0 && <HomePinnedConversations conversations={pinned} coworkerOf={coworkerOf} isOpen={isOpen} onOpen={onOpen} menuOf={menuOf} asleep={asleep} />}
            {groupByDay(others, time.day).map(({ day, entries }) => (
                <View key={day}>
                    <AppText variant="callout" tone="muted" accessibilityRole="header" maxFontSizeMultiplier={1.4} style={[ROW_LINE, { paddingHorizontal: HOME_GUTTER, paddingTop: 18, paddingBottom: spacing.sm }]}>
                        {day}
                    </AppText>
                    {entries.map(conversation => (
                        <Animated.View key={conversation.id} layout={layout} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
                            <ConversationRow conversation={conversation} coworker={coworkerOf(conversation)} selected={isOpen(conversation)} onPress={() => onOpen(conversation)} menu={menuOf(conversation)} asleep={asleep} />
                        </Animated.View>
                    ))}
                </View>
            ))}
            {list.loadingOlder && <HomeSkeleton rows={2} />}
        </>
    )
}

function ConversationRow({ conversation, coworker, selected, onPress, menu, asleep }: { conversation: Conversation; coworker: Coworker; selected: boolean; onPress: () => void; menu: ReactNode; asleep: boolean }) {
    const theme = useTheme()
    const pane = usePaneInsets()
    const width = usePaneSize().width - pane.left - pane.right
    const t = useTranslations('mobileHome')
    const state = asleep ? 'asleep' : conversationState(conversation.status, conversation.unseen ?? false)
    const stateLabel = useStateLabel(state, 1)
    // General carries no title of its own: what was last said there names it.
    const title = conversation.kind === 'general' ? conversation.lastMessage?.text || t('conversations.general') : conversation.title
    const label = t('row.label', { name: title, line: coworker.name })
    return (
        <LongPressMenu label={stateLabel ? t('row.label', { name: label, line: stateLabel }) : label} onPress={onPress} items={menu}>
            <View accessibilityState={{ selected }} style={{ width, backgroundColor: selected ? theme.muted : undefined }}>
                <CoworkerRowContent coworker={coworker} title={title} state={state} count={1} line={coworker.name} minutesAgo={minutesSince(conversation.updatedAt)} />
            </View>
        </LongPressMenu>
    )
}
