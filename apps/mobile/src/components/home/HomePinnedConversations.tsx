import { conversationState, coworkerNeedsYou, type Conversation } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { HOME_GUTTER } from '@/components/home/CoworkerRow'
import { PinnedFace, usePinnedCell } from '@/components/home/PinnedGrid'
import { LongPressMenu } from '@/components/ui/NativeMenu'
import { layoutTransition as layout } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

type HomePinnedConversationsProps = {
    conversations: Conversation[]
    coworkerOf: (conversation: Conversation) => Coworker
    isOpen: (conversation: Conversation) => boolean
    onOpen: (conversation: Conversation) => void
    menuOf: (conversation: Conversation) => ReactNode
    asleep: boolean
}

// The conversations kept at the top of the Home, as faces. General is known by its coworker, any other
// conversation by its title.
export function HomePinnedConversations({ conversations, coworkerOf, isOpen, onOpen, menuOf, asleep }: HomePinnedConversationsProps) {
    const theme = useTheme()
    const cell = usePinnedCell()
    const t = useTranslations('mobileHome.pinned')
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: HOME_GUTTER, paddingTop: spacing.md }}>
            {conversations.map(conversation => {
                const coworker = coworkerOf(conversation)
                const name = conversation.kind === 'general' ? coworker.name : conversation.title
                const state = asleep ? 'asleep' : conversationState(conversation.status, conversation.unseen ?? false)
                const waiting = state === 'waiting'
                const unread = coworkerNeedsYou(state)
                return (
                    <Animated.View key={conversation.id} layout={layout} entering={FadeIn.duration(180)} exiting={FadeOut.duration(120)}>
                        <LongPressMenu onPress={() => onOpen(conversation)} label={waiting ? t('waitingLabel', { name }) : unread ? t('unreadLabel', { name }) : name} items={menuOf(conversation)}>
                            <View style={{ borderRadius: spacing.lg, backgroundColor: isOpen(conversation) ? theme.muted : undefined }}>
                                <PinnedFace coworker={coworker} name={name} waiting={waiting} unread={unread} cell={cell} />
                            </View>
                        </LongPressMenu>
                    </Animated.View>
                )
            })}
        </View>
    )
}
