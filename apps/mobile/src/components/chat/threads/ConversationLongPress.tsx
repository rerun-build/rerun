import * as Clipboard from 'expo-clipboard'
import type { ReactElement } from 'react'
import { useTranslations } from 'use-intl'

import { MenuItem, MenuSection } from '@/components/ui/NativeMenu'
import * as Haptics from '@/lib/haptics'

import { RowLongPress } from './RowLongPress'
import { MoveToFolderMenu, type FolderActions } from './ThreadFolders'

async function copySessionId(sessionId: string) {
    await Clipboard.setStringAsync(sessionId)
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
}

// `title`: what the rename opens on. `folders`: where the conversation can be filed, once the coworker's
// engine keeps folders.
export type ConversationActions = { onRename: (threadId: string, title: string) => void; onMarkUnread: (threadId: string) => void; onArchive: (threadId: string) => void; onDelete: (threadId: string) => void; folders?: FolderActions }

// A conversation in a list: a tap opens it, a long press offers to rename it, copy its id (what a coworker
// reads it by from another conversation), mark it unread, file, archive or delete it. `unseen`: it already is.
export function ConversationLongPress({ threadId, title, label, unseen = false, onOpen, actions, children }: { threadId: string; title: string; label: string; unseen?: boolean; onOpen: (threadId: string) => void; actions: ConversationActions; children: ReactElement }) {
    const t = useTranslations('mobileChat.header')
    return (
        <RowLongPress
            label={label}
            onPress={() => onOpen(threadId)}
            items={
                <>
                    <MenuSection>
                        <MenuItem label={t('rename')} icon="pencil" onPress={() => actions.onRename(threadId, title)} />
                        <MenuItem label={t('copySessionId')} icon="copy" onPress={() => void copySessionId(threadId)} />
                        <MenuItem label={t('markUnread')} icon="circle-fill" disabled={unseen} onPress={() => actions.onMarkUnread(threadId)} />
                        {actions.folders && <MoveToFolderMenu conversationId={threadId} actions={actions.folders} />}
                        <MenuItem label={t('archiveConversation')} icon="archive" onPress={() => actions.onArchive(threadId)} />
                    </MenuSection>
                    <MenuSection>
                        <MenuItem label={t('deleteConversation')} icon="trash" destructive onPress={() => actions.onDelete(threadId)} />
                    </MenuSection>
                </>
            }
        >
            {children}
        </RowLongPress>
    )
}
