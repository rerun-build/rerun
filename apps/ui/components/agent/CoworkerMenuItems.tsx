'use client'

import { agentKindPolicy } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

import { ShareAgentDialog } from '@/components/agent/share/ShareAgentDialog'
import { DeleteAgentDialog } from '@/components/dialogs/DeleteAgentDialog'
import { RenameAgentDialog } from '@/components/dialogs/RenameAgentDialog'
import { ContextMenuItem, ContextMenuSeparator, ContextMenuSub, ContextMenuSubContent, ContextMenuSubTrigger } from '@/components/ui/context-menu'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger } from '@/components/ui/dropdown-menu'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useBoxViewer, useCanOnAgent, useSpaceIdsWhereCan } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useNotificationPrefs } from '@/hooks/useNotificationPrefs'
import type { IsoAgent } from '@/lib/board/types'
import type { CoworkerRule } from '@/lib/notifications/prefs'
import { ArrowRightIcon, BellOff, CalendarClock, CheckCheckIcon, CopyPlusIcon, Library, Link2, PanelRightIcon, PencilIcon, PlusIcon, StarIcon, Trash2Icon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useBuilderDialogsStore } from '@/stores/builder-dialogs.store'

// What a coworker's menu offers, the same on the board and in the Simple view's list. The phone's
// list, where the chat and the card are the panel's, leaves the first two out.
export type CoworkerMenuActions = {
    onNewConversation?: () => void
    onOpenCard?: () => void
    onRename?: () => void
    onShare?: () => void
    // Absent for a coworker whose kind is never copied, moved between Boxes or deleted.
    onDuplicate?: () => void
    // Only for the team of the organization that runs the workspace.
    onSaveAsTemplate?: () => void
    onMoveToBox?: (spaceId: string) => void
    onDelete?: () => void
    // On the phone's list, where a coworker is pinned to the top.
    pin?: { pinned: boolean; onToggle: () => void }
    // Puts its conversations in error aside, offered while it shows one.
    onClearError?: () => void
}

// The same items in a right-click menu and in a "…" one, each from its own kit.
export type MenuKit = {
    Item: typeof DropdownMenuItem | typeof ContextMenuItem
    Separator: typeof DropdownMenuSeparator | typeof ContextMenuSeparator
    Sub: typeof DropdownMenuSub | typeof ContextMenuSub
    SubTrigger: typeof DropdownMenuSubTrigger | typeof ContextMenuSubTrigger
    SubContent: typeof DropdownMenuSubContent | typeof ContextMenuSubContent
}

export const DROPDOWN_KIT: MenuKit = { Item: DropdownMenuItem, Separator: DropdownMenuSeparator, Sub: DropdownMenuSub, SubTrigger: DropdownMenuSubTrigger, SubContent: DropdownMenuSubContent }
export const CONTEXT_KIT: MenuKit = { Item: ContextMenuItem, Separator: ContextMenuSeparator, Sub: ContextMenuSub, SubTrigger: ContextMenuSubTrigger, SubContent: ContextMenuSubContent }

export function CoworkerMenuItems({ agent, actions, kit: { Item, Separator, Sub, SubTrigger, SubContent } }: { agent: IsoAgent; actions: CoworkerMenuActions; kit: MenuKit }) {
    const t = useTranslations('workspaceView.tile')
    const tMenu = useTranslations('builder.contextMenu')
    const canEdit = useCanOnAgent('coworkers.edit', agent.id)
    const editReason = useAgentPermissionReason('coworkers.edit', agent.id)
    const canShare = useCanOnAgent('coworkers.share', agent.id)
    const shareReason = useAgentPermissionReason('coworkers.share', agent.id)
    const canDuplicate = useCanOnAgent('coworkers.create', agent.id)
    const duplicateReason = useAgentPermissionReason('coworkers.create', agent.id)
    const canDelete = useCanOnAgent('coworkers.delete', agent.id)
    const deleteReason = useAgentPermissionReason('coworkers.delete', agent.id)
    const spaces = useBoardStore(s => s.spaces)
    const creatable = useSpaceIdsWhereCan('coworkers.create', { roleOnly: true })
    const features = useWorkspaceFeatures()
    const otherBoxes = spaces.filter(space => space.id !== agent.spaceId && creatable.has(space.id))
    const policy = agentKindPolicy(agent.kind ?? 'coworker')
    const renamable = policy.soulEditable && !!actions.onRename
    const shareable = policy.shareable && features.shareLinks && !!actions.onShare
    const duplicable = policy.duplicable && features.createCoworkers && !!actions.onDuplicate
    const onMoveToBox = policy.onBoard ? actions.onMoveToBox : undefined
    const movable = !!onMoveToBox
    const deletable = policy.deletable && features.createCoworkers && !!actions.onDelete
    const opens = policy.onBoard || !!(actions.onNewConversation || actions.onOpenCard || actions.pin || (actions.onClearError && agent.status === 'error' && !agent.disabledAt))
    const manages = renamable || shareable || duplicable || movable || !!actions.onSaveAsTemplate
    return (
        <>
            {actions.onNewConversation && (
                <Item onSelect={actions.onNewConversation} className="gap-2 whitespace-nowrap">
                    <PlusIcon className="size-4" />
                    {t('newConversation')}
                </Item>
            )}
            {actions.onOpenCard && (
                <Item onSelect={actions.onOpenCard} className="gap-2 whitespace-nowrap">
                    <PanelRightIcon className="size-4" />
                    {t('card')}
                </Item>
            )}
            {actions.onClearError && agent.status === 'error' && !agent.disabledAt && (
                <Item onSelect={actions.onClearError} className="gap-2 whitespace-nowrap">
                    <CheckCheckIcon className="size-4" />
                    {t('clearError')}
                </Item>
            )}
            {actions.pin && (
                <Item onSelect={actions.pin.onToggle} className="gap-2 whitespace-nowrap">
                    <StarIcon className="size-4" />
                    {actions.pin.pinned ? t('unpin') : t('pin')}
                </Item>
            )}
            {policy.onBoard && <NotifyItems agent={agent} Item={Item} />}
            {opens && manages && <Separator />}
            {renamable && (
                <TooltipDisabledReason reason={canEdit ? undefined : editReason} side="right" className="flex w-full">
                    <Item disabled={!canEdit} onSelect={actions.onRename} className="w-full gap-2 whitespace-nowrap">
                        <PencilIcon className="size-4" />
                        {tMenu('rename')}
                    </Item>
                </TooltipDisabledReason>
            )}
            {shareable && (
                <TooltipDisabledReason reason={canShare ? undefined : shareReason} side="right" className="flex w-full">
                    <Item disabled={!canShare} onSelect={actions.onShare} className="w-full gap-2 whitespace-nowrap">
                        <Link2 className="size-4" />
                        {tMenu('share')}
                    </Item>
                </TooltipDisabledReason>
            )}
            {duplicable && (
                <TooltipDisabledReason reason={canDuplicate ? undefined : duplicateReason} side="right" className="flex w-full">
                    <Item disabled={!canDuplicate} onSelect={actions.onDuplicate} className="w-full gap-2 whitespace-nowrap">
                        <CopyPlusIcon className="size-4" />
                        {tMenu('duplicate')}
                    </Item>
                </TooltipDisabledReason>
            )}
            {actions.onSaveAsTemplate && (
                <Item onSelect={actions.onSaveAsTemplate} className="w-full gap-2 whitespace-nowrap">
                    <Library className="size-4" />
                    {tMenu('saveAsTemplate')}
                </Item>
            )}
            {movable && (
                <Sub>
                    <TooltipDisabledReason reason={canEdit ? undefined : editReason} side="right" className="flex w-full">
                        <SubTrigger disabled={!canEdit} className="w-full gap-2 whitespace-nowrap">
                            <ArrowRightIcon className="size-4" />
                            {tMenu('moveToBox')}
                        </SubTrigger>
                    </TooltipDisabledReason>
                    <SubContent>
                        {otherBoxes.length === 0 ? (
                            <Item disabled>{tMenu('noOtherBox')}</Item>
                        ) : (
                            otherBoxes.map(space => (
                                <Item key={space.id} className="max-w-56 truncate" onSelect={() => onMoveToBox(space.id)}>
                                    {space.name?.trim() || tMenu('untitledBox')}
                                </Item>
                            ))
                        )}
                    </SubContent>
                </Sub>
            )}
            {deletable && (
                <>
                    {(opens || manages) && <Separator />}
                    <TooltipDisabledReason reason={canDelete ? undefined : deleteReason} side="right" className="flex w-full">
                        <Item variant="destructive" disabled={!canDelete} onSelect={actions.onDelete} className="w-full gap-2 whitespace-nowrap">
                            <Trash2Icon className="size-4" />
                            {tMenu('delete')}
                        </Item>
                    </TooltipDisabledReason>
                </>
            )}
        </>
    )
}

// What reaches the person from this coworker, switched off from its menu, with an Undo. The menu's
// content mounts only while it is open, so the preferences are read then.
function NotifyItems({ agent, Item }: { agent: IsoAgent; Item: MenuKit['Item'] }) {
    const t = useTranslations('workspaceView.tile')
    const { ruleOf, setCoworkerRule } = useNotificationPrefs()
    const rule = ruleOf(agent.id)

    const apply = (next: CoworkerRule, message: string) => {
        const previous = rule
        setCoworkerRule(agent.id, next)
        toast(message, { action: { label: t('undo'), onClick: () => setCoworkerRule(agent.id, previous) } })
    }

    return (
        <>
            {rule.mode !== 'muted' && (
                <Item onSelect={() => apply({ ...rule, mode: 'muted' }, t('muted', { name: agent.name }))} className="gap-2 whitespace-nowrap">
                    <BellOff className="size-4" />
                    <span className="truncate">{t('mute', { name: agent.name })}</span>
                </Item>
            )}
            {rule.follow && (
                <Item onSelect={() => apply({ ...rule, follow: false }, t('unfollowed', { name: agent.name }))} className="gap-2 whitespace-nowrap">
                    <CalendarClock className="size-4" />
                    {t('unfollow')}
                </Item>
            )}
        </>
    )
}

/**
 * The actions of a coworker's menu, the same wherever it opens, and the dialogs they open, to mount
 * once beside the menu: a menu's content unmounts as soon as it closes. A new conversation and the
 * card go through the store, which the board's panel and the Simple view both answer.
 */
export function useCoworkerMenu() {
    const tMenu = useTranslations('builder.contextMenu')
    const viewer = useBoxViewer()
    const agents = useBoardStore(s => s.agents)
    const canSaveAsTemplate = useBuilderDialogsStore(s => s.canSaveAsTemplate)
    const [renameAgentId, setRenameAgentId] = useState<string | null>(null)
    const [shareAgentId, setShareAgentId] = useState<string | null>(null)
    const [deleteAgentId, setDeleteAgentId] = useState<string | null>(null)

    const actionsFor = useCallback(
        (agentId: string): CoworkerMenuActions => ({
            onNewConversation: () => useBoardStore.getState().openAgentSurface(agentId, 'newThread'),
            onOpenCard: () => useBoardStore.getState().openAgentSurface(agentId, 'card'),
            onRename: () => setRenameAgentId(agentId),
            onShare: () => setShareAgentId(agentId),
            onDuplicate: () => {
                const agent = useBoardStore.getState().agents.find(a => a.id === agentId)
                if (agent) useBoardStore.getState().requestCreation({ kind: 'duplicate', agentId, agentName: agent.name, spaceId: agent.spaceId }, viewer)
            },
            onMoveToBox: spaceId => useBoardStore.getState().moveAgentToBox(agentId, spaceId, viewer),
            onDelete: () => setDeleteAgentId(agentId),
            onClearError: () => useBoardStore.getState().clearAgentErrors(agentId),
            ...(canSaveAsTemplate ? { onSaveAsTemplate: () => useBuilderDialogsStore.getState().openSaveAsTemplate(agentId) } : {}),
        }),
        [viewer, canSaveAsTemplate]
    )

    const nameOf = (agentId: string | null) => (agentId ? agents.find(a => a.id === agentId) : undefined)
    const dialogs = (
        <>
            <RenameAgentDialog
                agent={nameOf(renameAgentId)}
                open={!!renameAgentId}
                onOpenChange={open => {
                    if (!open) setRenameAgentId(null)
                }}
            />
            {shareAgentId && (
                <ShareAgentDialog
                    agentId={shareAgentId}
                    agentName={nameOf(shareAgentId)?.name ?? tMenu('thisCoworker')}
                    open
                    onOpenChange={open => {
                        if (!open) setShareAgentId(null)
                    }}
                />
            )}
            {deleteAgentId && (
                <DeleteAgentDialog
                    agentId={deleteAgentId}
                    agentName={nameOf(deleteAgentId)?.name}
                    open
                    onOpenChange={open => {
                        if (!open) setDeleteAgentId(null)
                    }}
                />
            )}
        </>
    )

    return { actionsFor, openShare: setShareAgentId, openDelete: setDeleteAgentId, dialogs }
}
