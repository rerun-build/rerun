import { conversationAgentStatus, conversationState, FOREMAN_AGENT_ID, type Conversation } from '@rerun/contracts'
import { groupByDay } from '@rerun/i18n/format'
import { View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { minutesSince } from '@/components/home/board'
import { CoworkerRow, HOME_GUTTER, ROW_LINE } from '@/components/home/CoworkerRow'
import { HomeSkeleton } from '@/components/home/HomeSkeleton'
import { AppText } from '@/components/ui/AppText'
import { PillButton } from '@/components/ui/PillButton'
import type { WorkspaceConversationList } from '@/data/useWorkspaceConversations'
import { useTimeFormat } from '@/lib/time'
import { layoutTransition as layout } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

type HomeConversationsProps = {
    list: WorkspaceConversationList
    // The name of each coworker of the Home, and of the Chief of Staff.
    nameOf: (agentId: string) => string
    isOpen: (conversation: Conversation) => boolean
    onOpen: (conversation: Conversation) => void
    // The machine is away: every coworker sleeps, whatever its conversations last said.
    asleep: boolean
}

// The Home's list when it shows conversations rather than coworkers, as the web's Classic view does: by
// day, each row named by its conversation, then whose it is.
export function HomeConversations({ list, nameOf, isOpen, onOpen, asleep }: HomeConversationsProps) {
    const t = useTranslations('mobileHome.conversations')
    const time = useTimeFormat()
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
    return (
        <>
            {groupByDay(list.conversations, time.day).map(({ day, entries }) => (
                <View key={day}>
                    <AppText variant="callout" tone="muted" accessibilityRole="header" maxFontSizeMultiplier={1.4} style={[ROW_LINE, { paddingHorizontal: HOME_GUTTER, paddingTop: 18, paddingBottom: spacing.sm }]}>
                        {day}
                    </AppText>
                    {entries.map(conversation => (
                        <Animated.View key={conversation.id} layout={layout} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
                            <ConversationRow conversation={conversation} name={nameOf(conversation.agentId)} selected={isOpen(conversation)} onPress={() => onOpen(conversation)} asleep={asleep} />
                        </Animated.View>
                    ))}
                </View>
            ))}
            {list.loadingOlder && <HomeSkeleton rows={2} />}
        </>
    )
}

function ConversationRow({ conversation, name, selected, onPress, asleep }: { conversation: Conversation; name: string; selected: boolean; onPress: () => void; asleep: boolean }) {
    const t = useTranslations('mobileHome.conversations')
    const { agentId } = conversation
    // General carries no title of its own: what was last said there names it.
    const title = conversation.kind === 'general' ? conversation.lastMessage?.text || t('general') : conversation.title
    return (
        <CoworkerRow
            coworker={{ id: agentId, kind: agentId === FOREMAN_AGENT_ID ? 'foreman' : 'coworker', name, status: asleep ? 'offline' : conversationAgentStatus(conversation.status) }}
            title={title}
            state={asleep ? 'asleep' : conversationState(conversation.status, conversation.unseen ?? false)}
            count={1}
            line={name}
            minutesAgo={minutesSince(conversation.updatedAt)}
            selected={selected}
            onPress={onPress}
        />
    )
}
