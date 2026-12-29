import { flatFolders, folderPath, folderTree, THREAD_FOLDER_DEPTH_MAX, totalOf, type ThreadFolder, type ThreadFolderNode } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassButton } from '@/components/ui/GlassButton'
import { Icon } from '@/components/ui/Icon'
import { MenuItem, MenuSection, SubMenu } from '@/components/ui/NativeMenu'
import { promptText } from '@/components/ui/system-dialogs'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { RowLongPress } from './RowLongPress'
import type { ThreadFolderBook } from './useThreadFolders'

// What the folder rows and the conversation menus do with the folders.
export type FolderActions = Pick<ThreadFolderBook, 'folders' | 'filedIn' | 'create' | 'rename' | 'remove' | 'file'>

function useFolderPrompts(book: Pick<FolderActions, 'create' | 'rename'>) {
    const t = useTranslations('mobileChat.panel.folders')
    const tCommon = useTranslations('mobileCommon')
    const ask = (title: string, submitLabel: string, current: string, onName: (name: string) => void) =>
        promptText({
            title,
            defaultValue: current,
            cancelLabel: tCommon('actions.cancel'),
            submitLabel,
            onSubmit: value => {
                const name = value.trim()
                if (name && name !== current) onName(name)
            },
        })
    return {
        // `then`: what to do with the folder once the hub made it, like filing the conversation that asked for it.
        askNew: (parentId: string | null, then?: (folder: ThreadFolder) => void) => ask(t('new'), t('create'), '', name => void book.create(parentId, name).then(folder => folder && then?.(folder))),
        askRename: (folder: ThreadFolder) => ask(t('rename'), t('save'), folder.name, name => book.rename(folder.id, name)),
    }
}

/** The rows of a conversation's long press that file it: every folder, the one it is in checked, and a new one. */
export function MoveToFolderMenu({ conversationId, actions }: { conversationId: string; actions: FolderActions }) {
    const t = useTranslations('mobileChat.panel.folders')
    const prompts = useFolderPrompts(actions)
    const currentId = actions.filedIn.get(conversationId) ?? null
    const nodes = flatFolders(folderTree(actions.folders))
    return (
        <SubMenu label={t('moveTo')} icon="folder">
            <MenuSection>
                {nodes.map(node => (
                    <MenuItem
                        key={node.id}
                        label={folderPath(actions.folders, node.id)
                            .map(folder => folder.name)
                            .join(' › ')}
                        icon={node.id === currentId ? 'check' : 'folder'}
                        onPress={() => actions.file(conversationId, node.id)}
                    />
                ))}
            </MenuSection>
            <MenuSection>
                {currentId && <MenuItem label={t('takeOut')} icon="circle-minus" onPress={() => actions.file(conversationId, null)} />}
                <MenuItem label={t('new')} icon="plus" onPress={() => prompts.askNew(null, folder => actions.file(conversationId, folder.id))} />
            </MenuSection>
        </SubMenu>
    )
}

// A folder of the list: a tap opens it, a long press offers a sub-folder, renaming or deleting it.
function FolderRow({ node, onOpen, actions }: { node: ThreadFolderNode; onOpen: (folderId: string) => void; actions: FolderActions }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.panel.folders')
    const prompts = useFolderPrompts(actions)
    return (
        <RowLongPress
            label={node.name}
            onPress={() => onOpen(node.id)}
            items={
                <>
                    <MenuSection>
                        {node.depth < THREAD_FOLDER_DEPTH_MAX - 1 && <MenuItem label={t('new')} icon="plus" onPress={() => prompts.askNew(node.id)} />}
                        <MenuItem label={t('rename')} icon="pencil" onPress={() => prompts.askRename(node)} />
                    </MenuSection>
                    <MenuSection>
                        <MenuItem label={t('delete')} icon="trash" destructive onPress={() => actions.remove(node.id)} />
                    </MenuSection>
                </>
            }
        >
            <View style={{ marginHorizontal: spacing.sm, paddingHorizontal: spacing.md, minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Icon name="folder" size={18} color={theme.mutedForeground} />
                <AppText numberOfLines={1} maxFontSizeMultiplier={1.4} style={{ flex: 1, fontFamily: fonts.regular, fontSize: 17, lineHeight: 22, color: theme.foreground }}>
                    {node.name}
                </AppText>
                <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                    {totalOf(node)}
                </AppText>
                <Icon name="chevron-right" size={14} color={theme.mutedForeground} />
            </View>
        </RowLongPress>
    )
}

/** The top folders under the routines, and a row to make one. */
export function FolderSection({ actions, onOpen, label }: { actions: FolderActions; onOpen: (folderId: string) => void; label: (text: string) => ReactNode }) {
    const t = useTranslations('mobileChat.panel.folders')
    const theme = useTheme()
    const prompts = useFolderPrompts(actions)
    const top = folderTree(actions.folders)
    return (
        <View>
            {label(t('title'))}
            {top.map(node => (
                <FolderRow key={node.id} node={node} onOpen={onOpen} actions={actions} />
            ))}
            <Pressable onPress={() => prompts.askNew(null)} accessibilityRole="button" accessibilityLabel={t('new')} style={({ pressed }) => ({ marginHorizontal: spacing.sm, paddingHorizontal: spacing.md, minHeight: 44, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                <Icon name="plus" size={18} color={theme.mutedForeground} />
                <AppText tone="muted" maxFontSizeMultiplier={1.4} style={{ fontFamily: fonts.regular, fontSize: 17, lineHeight: 22 }}>
                    {t('new')}
                </AppText>
            </Pressable>
        </View>
    )
}

type FolderViewProps = {
    folderId: string
    actions: FolderActions
    // Its conversations, drawn as the list draws its rows; null while the first page is on its way.
    rows: ReactNode
    empty: boolean
    onOpen: (folderId: string | null) => void
}

// A folder pushed over the list, as a routine is: its sub-folders, then its conversations.
export function FolderView({ folderId, actions, rows, empty, onOpen }: FolderViewProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileChat.panel.folders')
    const tPanel = useTranslations('mobileChat.panel')
    const prompts = useFolderPrompts(actions)
    const path = folderPath(actions.folders, folderId)
    const current = path.at(-1)
    const children = flatFolders(folderTree(actions.folders)).filter(node => node.parentId === folderId)
    if (!current) return null
    const back = path.at(-2)
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView contentContainerStyle={{ paddingTop: insets.top + spacing.sm, paddingBottom: insets.bottom + spacing.xl }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, marginBottom: spacing.sm }}>
                    <GlassButton symbol="chevron-left" label={back?.name ?? tPanel('back')} onPress={() => onOpen(back?.id ?? null)} />
                    <View style={{ flex: 1 }}>
                        <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                            {current.name}
                        </AppText>
                        {back && (
                            <AppText variant="caption" tone="muted" numberOfLines={1} maxFontSizeMultiplier={1.2}>
                                {back.name}
                            </AppText>
                        )}
                    </View>
                    {path.length < THREAD_FOLDER_DEPTH_MAX && <GlassButton symbol="plus" label={t('new')} onPress={() => prompts.askNew(folderId)} />}
                </View>
                {children.map(node => (
                    <FolderRow key={node.id} node={node} onOpen={onOpen} actions={actions} />
                ))}
                {rows}
                {empty && children.length === 0 && (
                    <AppText variant="callout" tone="muted" style={{ paddingHorizontal: spacing.lg + spacing.sm, paddingTop: spacing.lg }}>
                        {t('empty')}
                    </AppText>
                )}
            </ScrollView>
        </View>
    )
}
