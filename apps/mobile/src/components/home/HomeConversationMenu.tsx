import { conversationPinOf, type Conversation } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { Alert } from 'react-native'
import { useTranslations } from 'use-intl'

import { markConversationUnread } from '@/api/chat'
import { useAuth } from '@/auth/AuthProvider'
import { useConversationArchive } from '@/components/chat/useConversationArchive'
import { MenuItem } from '@/components/ui/NativeMenu'
import type { WorkspaceConversationList } from '@/data/useWorkspaceConversations'

export const pinnableOf = (conversation: Conversation) => (conversation.id ? { id: conversation.id, agentId: conversation.agentId, general: conversation.kind === 'general' } : null)

/** The long-press menu of each conversation of the Home. `onArchived`: once the hub took it. */
export function useConversationMenu({ list, pinnedIds, onArchived }: { list: WorkspaceConversationList; pinnedIds: readonly string[]; onArchived: (id: string) => void }): (conversation: Conversation) => ReactNode {
    const t = useTranslations('mobileHome.row')
    const tHeader = useTranslations('mobileChat.header')
    const tCommon = useTranslations('mobileCommon')
    const { session, me } = useAuth()
    const { archive } = useConversationArchive({ onGone: onArchived, reload: async () => list.reload() })
    const failed = (title: string) => (error: unknown) => Alert.alert(title, error instanceof Error ? error.message : tCommon('errors.tryAgainShortly'))

    const markUnread = (id: string) => {
        if (!session || !me) return
        markConversationUnread({ accessToken: session.access_token, workspaceId: me.workspace.id }, id).then(list.reload, failed(tHeader('markUnreadFailed')))
    }

    return function menuOf(conversation) {
        const pinnable = pinnableOf(conversation)
        if (!pinnable) return null
        const { id, general } = pinnable
        const pinned = pinnedIds.includes(id)
        return (
            <>
                {list.state === 'ready' && list.pins && <MenuItem label={pinned ? t('unpin') : t('pinToTop')} icon={pinned ? 'pin-off' : 'pin'} onPress={() => void list.setPinned(conversationPinOf(pinnable), !pinned).catch(failed(t('pinFailed')))} />}
                <MenuItem label={tHeader('markUnread')} icon="circle-fill" disabled={conversation.unseen ?? false} onPress={() => markUnread(id)} />
                {!general && <MenuItem label={tHeader('archiveConversation')} icon="archive" onPress={() => archive(id)} />}
            </>
        )
    }
}
