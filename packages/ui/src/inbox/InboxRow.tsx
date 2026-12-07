'use client'

import { memo, useLayoutEffect, useRef, useState, type ComponentProps, type ComponentType, type KeyboardEvent, type ReactNode } from 'react'

import { cn } from '../cn'
import { CheckCheckIcon } from '../icons'
import { useKitTranslations, useUiLocale } from '../locale'
import { Button } from '../primitives'
import { TooltipLabeled } from '../primitives/tooltip'
import { shortRelativeTime } from '../time'
import { ATTENTION_STATUS_META } from './attention'
import { AttentionBuddy } from './AttentionBuddy'
import { MemberAvatar } from './MemberAvatar'
import { statusSentence } from './status-sentence'
import type { InboxEntry, RowMenuProps } from './types'

const noop = () => {}

type InboxRowProps<T extends InboxEntry> = { item: T; onOpen: (item: T) => void; onMarkRead: (item: T) => void; reason?: ReactNode; Menu?: ComponentType<RowMenuProps<T>>; onMenuOpenChange?: (open: boolean) => void }

// `memo` drops the type parameter: the cast gives it back, so a row hands its caller the item type it was given.
export const InboxRow = memo(function InboxRow({ item, onOpen, onMarkRead, reason, Menu, onMenuOpenChange = noop }: InboxRowProps<InboxEntry>) {
    const locale = useUiLocale()
    const t = useKitTranslations()
    const meta = ATTENTION_STATUS_META[item.status] ?? ATTENTION_STATUS_META.waiting_human
    // A Radix tooltip per row made opening the card slow. The button only shows on hover or focus
    // anyway, so its tooltip is mounted the first time the row gets either.
    // Arming swaps the button for a new one: if it held the keyboard focus, the new one takes it back.
    const [tooltipArmed, setTooltipArmed] = useState(false)
    const markReadRef = useRef<HTMLButtonElement>(null)
    const refocusMarkRead = useRef(false)
    const armTooltip = () => {
        if (tooltipArmed) return
        refocusMarkRead.current = document.activeElement === markReadRef.current
        setTooltipArmed(true)
    }
    useLayoutEffect(() => {
        if (!tooltipArmed || !refocusMarkRead.current) return
        refocusMarkRead.current = false
        markReadRef.current?.focus()
    }, [tooltipArmed])

    // A row carrying its own button cannot be a <button>: nested buttons are invalid HTML.
    const activate = (event: KeyboardEvent<HTMLDivElement>) => {
        if (event.key !== 'Enter' && event.key !== ' ') return
        event.preventDefault()
        onOpen(item)
    }

    return (
        <div
            role="button"
            tabIndex={0}
            onClick={() => onOpen(item)}
            onKeyDown={activate}
            onPointerEnter={armTooltip}
            onFocus={armTooltip}
            className="group flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-2 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
            <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full bg-current', meta.color)} />
            {item.actor ? (
                <MentionRowBody item={item} actor={item.actor} />
            ) : (
                <>
                    <AttentionBuddy agentId={item.agentId} status={item.status} />
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <div className="flex items-baseline justify-between gap-2">
                            <span title={item.message ?? undefined} className="truncate text-sm font-medium text-foreground">
                                {item.message ?? item.title}
                            </span>
                            {item.updatedAt && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{shortRelativeTime(item.updatedAt, locale)}</span>}
                        </div>
                        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                            <span className="truncate">{item.message ? `${item.agentName} · ${item.title}` : statusSentence(item, t)}</span>
                            {(item.count ?? 1) > 1 && <span className="shrink-0 tabular-nums">×{item.count}</span>}
                        </span>
                        {reason && <span className="truncate text-[11px] text-muted-foreground/80">{reason}</span>}
                    </div>
                </>
            )}
            <RevealOnHover>
                {tooltipArmed ? (
                    <TooltipLabeled label={t('inbox.markRead')}>
                        <MarkReadButton ref={markReadRef} onMarkRead={() => onMarkRead(item)} />
                    </TooltipLabeled>
                ) : (
                    <MarkReadButton ref={markReadRef} onMarkRead={() => onMarkRead(item)} />
                )}
            </RevealOnHover>
            {/* React bubbles through portals: the menu's own clicks would open the row. */}
            {Menu && (
                <span className="shrink-0" onClick={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()}>
                    <Menu item={item} onOpenChange={onMenuOpenChange} />
                </span>
            )}
        </div>
    )
}) as <T extends InboxEntry>(props: InboxRowProps<T>) => ReactNode

// A teammate's mention: their face, what they did, and the start of what they wrote on two lines.
function MentionRowBody({ item, actor }: { item: InboxEntry; actor: NonNullable<InboxEntry['actor']> }) {
    const locale = useUiLocale()
    return (
        <>
            <MemberAvatar name={actor.name} photo={actor.avatarUrl} size={28} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{item.title}</span>
                    {item.updatedAt && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{shortRelativeTime(item.updatedAt, locale)}</span>}
                </div>
                {item.message && <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">{item.message}</span>}
            </div>
        </>
    )
}

// Spreads what the tooltip trigger slots onto it (ref, data-state, pointer handlers) and keeps its own click.
function MarkReadButton({ onMarkRead, onClick, onKeyDown, ...props }: { onMarkRead: () => void } & ComponentProps<typeof Button>) {
    const t = useKitTranslations()
    return (
        <Button
            {...props}
            size="icon-sm"
            variant="outline"
            aria-label={t('inbox.markRead')}
            onClick={event => {
                event.stopPropagation()
                onClick?.(event)
                onMarkRead()
            }}
            onKeyDown={event => {
                event.stopPropagation()
                onKeyDown?.(event)
            }}
        >
            <CheckCheckIcon className="size-3.5" />
        </Button>
    )
}

// A finger has no hover: on touch screens the action simply stays out.
function RevealOnHover({ children }: { children: ReactNode }) {
    return (
        <span className="grid shrink-0 transition-[grid-template-columns,opacity] duration-200 ease-out pointer-fine:grid-cols-[0fr] pointer-fine:opacity-0 pointer-fine:group-hover:grid-cols-[1fr] pointer-fine:group-hover:opacity-100 pointer-fine:group-focus-within:grid-cols-[1fr] pointer-fine:group-focus-within:opacity-100 motion-reduce:transition-none">
            <span className="overflow-hidden">{children}</span>
        </span>
    )
}
