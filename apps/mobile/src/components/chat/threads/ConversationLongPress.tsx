import { useState, type ReactElement } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { LongPressMenu, MenuItem, MenuSection } from '@/components/ui/NativeMenu'

// `title`: what the rename opens on.
export type ConversationActions = { onRename: (threadId: string, title: string) => void; onArchive: (threadId: string) => void; onDelete: (threadId: string) => void }

// A conversation in a list: a tap opens it, a long press offers to rename, archive or delete it. The
// native menu takes the size of what it holds: the row is given the width of its place, so a long title
// is cut at the edge of the list.
export function ConversationLongPress({ threadId, title, label, onOpen, actions, children }: { threadId: string; title: string; label: string; onOpen: (threadId: string) => void; actions: ConversationActions; children: ReactElement }) {
    const t = useTranslations('mobileChat.header')
    const [width, setWidth] = useState(0)
    return (
        <View onLayout={event => setWidth(event.nativeEvent.layout.width)}>
            {width > 0 && (
                <LongPressMenu
                    label={label}
                    onPress={() => onOpen(threadId)}
                    items={
                        <>
                            <MenuSection>
                                <MenuItem label={t('rename')} icon="pencil" onPress={() => actions.onRename(threadId, title)} />
                                <MenuItem label={t('archiveConversation')} icon="archive" onPress={() => actions.onArchive(threadId)} />
                            </MenuSection>
                            <MenuSection>
                                <MenuItem label={t('deleteConversation')} icon="trash" destructive onPress={() => actions.onDelete(threadId)} />
                            </MenuSection>
                        </>
                    }
                >
                    <View style={{ width }}>{children}</View>
                </LongPressMenu>
            )}
        </View>
    )
}
