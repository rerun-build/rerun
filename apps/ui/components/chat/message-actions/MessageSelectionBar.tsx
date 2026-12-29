'use client'

import type { ReactionChip } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import type { ComponentProps, ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { MESSAGE_ACTION_KEYS, type MessageAction } from '@/lib/chat/message-actions'
import { cn } from '@/lib/utils'

import { QuickReactions } from '@/components/chat/reactions/MessageReactions'

import type { MessageActionItem } from './message-action-items'
import { useRowDetail } from './useRowDetail'

const LABEL_KEYS = { edit: 'edit', regenerate: 'regenerate', readAloud: 'readAloud', copy: 'copy', link: 'link', appLink: 'copyAppLink', fork: 'fork', delete: 'delete' } as const

type MessageSelectionBarProps = {
    items: MessageActionItem[]
    isUser: boolean
    leaving?: boolean
    onAction: (action: MessageAction) => void
    reactions?: { chips: ReactionChip[]; onReact: (emoji: string) => void }
}

// Under the selected message: the reactions, then each action with its key, always on one line. Once the
// message is let go, it fades and folds away so the thread closes up smoothly instead of jumping.
export function MessageSelectionBar({ items, isUser, leaving = false, onAction, reactions }: MessageSelectionBarProps) {
    const t = useTranslations('chat.messageActions')
    const shown = items.filter(item => !item.menuOnly)
    const { ref, detail } = useRowDetail(shown.map(item => t(LABEL_KEYS[item.action])).join())
    return (
        <div
            data-message-actions=""
            data-message-bar=""
            aria-hidden={leaving || undefined}
            className={cn(
                'mt-1 flex max-w-full scroll-mb-5 flex-col rounded-xl border border-border bg-popover shadow-md',
                reactions ? '[--message-bar-height:5rem]' : '[--message-bar-height:2.5rem]',
                isUser ? 'self-end' : 'self-start',
                leaving ? cn('pointer-events-none overflow-hidden animate-[message-bar-fold_200ms_cubic-bezier(0.4,0,0.2,1)_forwards]', isUser ? 'origin-top-right' : 'origin-top-left') : 'animate-in fade-in zoom-in-95'
            )}
            onClick={event => event.stopPropagation()}
        >
            {reactions && <QuickReactions chips={reactions.chips} onReact={reactions.onReact} />}
            <div ref={ref} data-detail={detail} className="group/actions flex items-center p-1">
                {shown.map(item => (
                    <ActionTip key={item.action} item={item} keyShown={detail === 'keys'} className={cn('shrink-0', item.action === 'delete' && 'ms-auto')}>
                        <ActionButton item={item} onAction={onAction}>
                            <span className="group-data-[detail=icons]/actions:hidden">{t(LABEL_KEYS[item.action])}</span>
                            <span className="font-mono text-[10px] text-muted-foreground/70 group-data-[detail=icons]/actions:hidden group-data-[detail=labels]/actions:hidden">{MESSAGE_ACTION_KEYS[item.action]}</span>
                        </ActionButton>
                    </ActionTip>
                ))}
            </div>
        </div>
    )
}

// Why the action is off, else its name and its key when the button has no room to show the key.
function ActionTip({ item, keyShown, className, children }: { item: MessageActionItem; keyShown: boolean; className?: string; children: ReactNode }) {
    const t = useTranslations('chat.messageActions')
    if (item.disabledReason)
        return (
            <TooltipDisabledReason reason={item.disabledReason} className={className}>
                {children}
            </TooltipDisabledReason>
        )
    if (keyShown) return <>{children}</>
    return (
        <TooltipLabeled
            side="bottom"
            label={
                <>
                    {t(LABEL_KEYS[item.action])}
                    <span className="font-mono opacity-60">{MESSAGE_ACTION_KEYS[item.action]}</span>
                </>
            }
        >
            {children}
        </TooltipLabeled>
    )
}

type ActionButtonProps = ComponentProps<typeof Button> & { item: MessageActionItem; onAction: (action: MessageAction) => void }

// `props` and `onClick`: what the tooltip around the button sets on it, its click closes the tooltip.
function ActionButton({ item, onAction, onClick, children, ...props }: ActionButtonProps) {
    const t = useTranslations('chat.messageActions')
    const { action, icon: Icon, disabledReason } = item
    const key = MESSAGE_ACTION_KEYS[action]
    return (
        <Button
            {...props}
            variant="ghost"
            size="sm"
            disabled={!!disabledReason}
            className={cn('h-7 shrink-0 gap-1.5 px-2 text-xs font-normal', action === 'delete' && 'ms-auto text-destructive hover:text-destructive')}
            onClick={event => {
                onClick?.(event)
                onAction(action)
            }}
            aria-label={t(LABEL_KEYS[action])}
            aria-keyshortcuts={key === '⌫' ? 'Backspace' : key}
        >
            <Icon className="size-3.5" />
            {children}
        </Button>
    )
}
