'use client'

import { useTranslations } from 'next-intl'

import type { MenuKit } from '@/components/agent/CoworkerMenuItems'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'

type DeleteConversationItemProps = {
    kit: Pick<MenuKit, 'Item' | 'Separator'>
    onDelete: () => void
    lockedReason?: string
    side?: 'left' | 'right'
    className?: string
}

/** Delete, alone at the end of the menu of a conversation: greyed out with why on a machine that cannot. */
export function DeleteConversationItem({ kit: { Item, Separator }, onDelete, lockedReason, side = 'right', className }: DeleteConversationItemProps) {
    const t = useTranslations('agent.agentChatsList')
    return (
        <>
            <Separator />
            <TooltipDisabledReason reason={lockedReason} side={side} className="flex w-full">
                <Item variant="destructive" disabled={!!lockedReason} onSelect={onDelete} className={cn('w-full', className)}>
                    <Trash2Icon className="size-4" />
                    {t('delete')}
                </Item>
            </TooltipDisabledReason>
        </>
    )
}
