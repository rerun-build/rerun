'use client'

import { useTranslations } from 'next-intl'
import type { ReactionChip } from '@rerun/contracts'
import { useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { toast } from 'sonner'

import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from '@/components/ui/context-menu'
import { MESSAGE_ACTION_KEYS, selectedTextIn, type MessageAction } from '@/lib/chat/message-actions'
import { ImageIcon } from '@/lib/icons'
import { writeImage } from '@/lib/use-copy'
import { cn } from '@/lib/utils'

import { MessageReactionChips } from '@/components/chat/reactions/MessageReactions'

import { MessageSelectionBar } from './MessageSelectionBar'
import type { MessageActionItem } from './message-action-items'
import { MessageMenuHoldProvider } from './message-menu-hold'

const MENU_LABEL_KEYS = { edit: 'edit', regenerate: 'regenerate', readAloud: 'readAloud', copy: 'copy', link: 'copyLink', appLink: 'copyAppLink', fork: 'fork', delete: 'delete' } as const

// A click on a link, a button or a step of the message does what it does there, and dragging over
// text to copy it selects nothing.
function isSelectionClick(event: MouseEvent<HTMLElement>): boolean {
    if (window.getSelection()?.toString()) return false
    const target = event.target as HTMLElement
    return !target.closest('a, button, input, textarea, select, summary, label, [role="button"], [role="link"], [role="menuitem"], [data-message-actions]')
}

// The address of the picture under the pointer, which its thumbnail carries.
const pictureUnder = (target: EventTarget): string | null => (target instanceof Element ? (target.closest<HTMLElement>('[data-picture-src]')?.dataset.pictureSrc ?? null) : null)

type SelectableMessageProps = {
    messageId: string
    isUser: boolean
    selected: boolean
    // Just let go: the bar folds away while the highlight fades.
    leaving?: boolean
    items: MessageActionItem[]
    onSelect: () => void
    // `selectedText`: what was highlighted over the message when its menu opened, for Copy.
    onAction: (action: MessageAction, selectedText?: string) => void
    // The emojis set on it and how to set one, in a conversation that takes reactions.
    reactions?: { chips: ReactionChip[]; onReact: (emoji: string) => void }
    // Under the message while it is read out loud.
    reading?: ReactNode
    children: ReactNode
}

// One message of the chat as the actions see it: a click or the arrows select it, the bar under it
// and the menu of a right click (a long press on a touch screen) run the same actions.
export function SelectableMessage({ messageId, isUser, selected, leaving = false, items, onSelect, onAction, reactions, reading, children }: SelectableMessageProps) {
    const t = useTranslations('chat.messageActions')
    const tAttachments = useTranslations('chat.attachments')
    const [picture, setPicture] = useState<string | null>(null)
    const [menuHeld, setMenuHeld] = useState(false)
    // Kept when the menu opens, since a click in the menu may clear the highlight before Copy runs.
    // Only a highlight already there at the press counts: Safari selects the word under the right
    // click before the menu opens, which would turn Copy into a copy of that one word.
    const pressSelection = useRef<string | null>(null)
    const menuSelection = useRef<string | null>(null)
    const copyPicture = (src: string) =>
        writeImage(src).then(
            () => toast.success(tAttachments('imageCopied')),
            () => toast.error(tAttachments('imageCopyFailed'))
        )
    return (
        <ContextMenu>
            <ContextMenuTrigger asChild disabled={menuHeld}>
                <div
                    data-message-id={messageId}
                    data-selected={selected || undefined}
                    data-leaving={leaving || undefined}
                    onPointerDown={event => {
                        pressSelection.current = selectedTextIn(event.currentTarget, window.getSelection())
                        menuSelection.current = null
                        // A long press opens the menu from here, without a `contextmenu` of its own.
                        setPicture(pictureUnder(event.target))
                    }}
                    onContextMenu={event => {
                        const opened = selectedTextIn(event.currentTarget, window.getSelection())
                        menuSelection.current = opened !== null && opened === pressSelection.current ? opened : null
                        setPicture(pictureUnder(event.target))
                    }}
                    onClick={event => {
                        if (isSelectionClick(event)) onSelect()
                    }}
                    className={cn(
                        '@container group/row relative -mx-2 flex scroll-mt-32 scroll-mb-4 flex-col rounded-xl px-2 py-1 transition-[color,background-color,box-shadow]',
                        selected && 'bg-muted/60 ring-1 ring-border',
                        leaving && 'ring-1 ring-transparent hover:bg-muted/30 duration-200 ease-out [&_[data-message-hover-actions]]:animate-[message-hover-actions-settle_200ms_cubic-bezier(0.4,0,0.2,1)_forwards]',
                        !selected && !leaving && 'cursor-default hover:bg-muted/30'
                    )}
                >
                    <MessageMenuHoldProvider value={setMenuHeld}>{children}</MessageMenuHoldProvider>
                    {/* Below the row of actions a reply shows on hover, which takes no room of its own. */}
                    {reading && <div className="mt-4 self-start">{reading}</div>}
                    {reactions && <MessageReactionChips chips={reactions.chips} isUser={isUser} onToggle={reactions.onReact} />}
                    {(selected || leaving) && <MessageSelectionBar items={items} isUser={isUser} leaving={leaving} onAction={onAction} reactions={reactions} />}
                </div>
            </ContextMenuTrigger>
            <ContextMenuContent className="min-w-48">
                {picture && (
                    <>
                        <ContextMenuItem onSelect={() => void copyPicture(picture)}>
                            <ImageIcon className="size-4" />
                            {tAttachments('copyImage')}
                        </ContextMenuItem>
                        <ContextMenuSeparator />
                    </>
                )}
                {items.map(({ action, icon: Icon, disabledReason, label }) => (
                    <MenuRow key={action} action={action} separated={action === 'delete'} disabled={!!disabledReason} onAction={action => onAction(action, menuSelection.current ?? undefined)}>
                        <Icon className="size-4" />
                        {t(label ?? MENU_LABEL_KEYS[action])}
                    </MenuRow>
                ))}
            </ContextMenuContent>
        </ContextMenu>
    )
}

function MenuRow({ action, separated, disabled, onAction, children }: { action: MessageAction; separated: boolean; disabled: boolean; onAction: (action: MessageAction) => void; children: ReactNode }) {
    return (
        <>
            {separated && <ContextMenuSeparator />}
            <ContextMenuItem variant={action === 'delete' ? 'destructive' : 'default'} disabled={disabled} onSelect={() => onAction(action)}>
                {children}
                {MESSAGE_ACTION_KEYS[action] && <span className="ms-auto ps-6 font-mono text-[11px] text-muted-foreground">{MESSAGE_ACTION_KEYS[action]}</span>}
            </ContextMenuItem>
        </>
    )
}
