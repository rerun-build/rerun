'use client'

import { useTranslations } from 'next-intl'
import type { ReactNode } from 'react'

import { CONTEXT_KIT, DROPDOWN_KIT, type MenuKit } from '@/components/agent/CoworkerMenuItems'
import { DeleteConversationItem } from '@/components/agent/sheet/DeleteConversationItem'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ArchiveIcon, CircleIcon, EllipsisIcon, PinIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type ConversationActions = {
    pinned: boolean
    onTogglePin: () => void
    // Undefined on one already unread.
    onMarkUnread?: () => void
    // Undefined on General, which is never archived nor deleted.
    onArchive?: () => void
    onDelete?: () => void
    deleteLockedReason?: string
    // Archiving one that still works stops it first.
    working: boolean
}

function ConversationMenuItems({ actions, kit }: { actions: ConversationActions; kit: MenuKit }) {
    const { Item, Separator } = kit
    const t = useTranslations('workspaceView.tile')
    const tList = useTranslations('agent.agentChatsList')
    const tSession = useTranslations('agent.sessionRename')
    return (
        <>
            <Item onSelect={actions.onTogglePin} className="gap-2 whitespace-nowrap">
                <PinIcon className="size-4" />
                {actions.pinned ? t('unpin') : t('pin')}
            </Item>
            <Item disabled={!actions.onMarkUnread} onSelect={actions.onMarkUnread} className="gap-2 whitespace-nowrap">
                <CircleIcon className="size-4" />
                {tSession('markUnread')}
            </Item>
            {actions.onArchive && (
                <>
                    <Separator />
                    <Item onSelect={actions.onArchive} className="gap-2 whitespace-nowrap">
                        <ArchiveIcon className="size-4" />
                        {actions.working ? tList('stopAndArchive') : tList('archive')}
                    </Item>
                </>
            )}
            {actions.onDelete && <DeleteConversationItem kit={kit} onDelete={actions.onDelete} lockedReason={actions.deleteLockedReason} className="gap-2 whitespace-nowrap" />}
        </>
    )
}

export function ConversationContextMenu({ actions, children }: { actions: ConversationActions; children: ReactNode }) {
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
            <ContextMenuContent>
                <ConversationMenuItems actions={actions} kit={CONTEXT_KIT} />
            </ContextMenuContent>
        </ContextMenu>
    )
}

/** The same menu behind a "…", over the time of the row: for a mouse on hover, and always there on a touch screen. */
export function ConversationMoreMenu({ actions, title, className }: { actions: ConversationActions; title: string; className: string }) {
    const t = useTranslations('agent.agentChatsList')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={t('moreFor', { title })} className={cn('absolute opacity-0 group-hover/row:opacity-100 group-focus-within/row:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100', className)}>
                    <EllipsisIcon className="size-3.5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="right" className="w-auto">
                <ConversationMenuItems actions={actions} kit={DROPDOWN_KIT} />
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
