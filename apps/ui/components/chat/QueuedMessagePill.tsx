'use client'

import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type UniqueIdentifier } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PromptInputButton } from '@/components/ai-elements/prompt-input'
import { TooltipDisabledReason, TooltipProvider } from '@/components/ui/tooltip'
import { useModKeyLabel } from '@/hooks/useModKeyLabel'
import { useEnterKey } from '@/lib/chat/enter-key'
import { queuedPreview, type QueuedMessage } from '@/lib/chat/queued-message'
import { alongTheAxis } from '@/lib/dnd'
import { ClockIcon, CornerDownLeftIcon, GripVerticalIcon, PaperclipIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { cssBezier, DURATION, EASE } from '@rerun/ui/motion'
import { Badge, ScrollFade, Stripes } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useId, useMemo, useState, type SyntheticEvent } from 'react'

// A Tailwind `mask-[…]` class did not apply to the separator, hence the inline style.
const SEPARATOR_FADE = 'linear-gradient(to right, transparent, black 45%, black 55%, transparent)'

const SORT_TRANSITION = { duration: DURATION.base * 1000, easing: cssBezier(EASE.standard) }
const alongTheList = alongTheAxis('y')

// A press on a button of the line stays a press: it neither picks the line up nor, from the keyboard, starts a drag.
const keepToButton = (event: SyntheticEvent) => event.stopPropagation()

export type QueuedMessagePillProps = {
    /** The messages waiting, in the order they leave. */
    items: QueuedMessage[]
    /** A run still holds the conversation, so sending now means stopping it first. */
    busy: boolean
    /** A stop or a send is under way: every action waits rather than fire twice. */
    pending: boolean
    onSendNow: (id: string) => void
    onRemove: (id: string) => void
    /** A line dragged up or down: `id` takes the place `toId` held. */
    onMove: (id: string, toId: string) => void
    onClear: () => void
}

/** `first`: the message ⌘↵ sends from an empty composer during a run, whose tooltip then shows the shortcut (unless Enter starts a new line, where ⌘↵ queues). */
type RowProps = { item: QueuedMessage; first: boolean } & Pick<QueuedMessagePillProps, 'busy' | 'pending' | 'onSendNow' | 'onRemove'>

function QueuedRow({ item, first, busy, pending, onSendNow, onRemove }: RowProps) {
    const t = useTranslations('chat.queued')
    const mod = useModKeyLabel()
    const enterKey = useEnterKey()
    const preview = queuedPreview(item.text)
    // A disabled button emits no hover of its own, so the reason has to come from the wrapper.
    const waiting = pending ? t('stopping') : undefined
    return (
        <>
            <span className="relative min-w-0 flex-1 truncate text-muted-foreground text-xs" title={preview.text || undefined}>
                {preview.text || t('attachmentsOnly')}
            </span>
            {preview.attachments.length > 0 && (
                <span className="relative flex shrink-0 items-center gap-1 text-muted-foreground text-xs" title={preview.attachments.join(', ')}>
                    <PaperclipIcon className="size-3" />
                    {preview.attachments.length}
                </span>
            )}
            <span className="contents" onMouseDown={keepToButton} onTouchStart={keepToButton} onKeyDown={keepToButton}>
                <TooltipDisabledReason reason={waiting} className="relative shrink-0">
                    <PromptInputButton className="relative" tooltip={waiting ? undefined : { content: busy ? t('sendNowStops') : t('sendNow'), shortcut: first && busy && enterKey === 'send' ? `${mod}↵` : undefined }} aria-label={t('sendNowLabel')} disabled={pending} onClick={() => onSendNow(item.id)}>
                        {/* The composer's own send glyph: same action, so the same arrow. */}
                        <CornerDownLeftIcon className="size-4 rotate-90" />
                    </PromptInputButton>
                </TooltipDisabledReason>
                <TooltipDisabledReason reason={waiting} className="relative shrink-0">
                    <PromptInputButton className="relative" tooltip={waiting ? undefined : t('remove')} aria-label={t('removeLabel')} disabled={pending} onClick={() => onRemove(item.id)}>
                        <XIcon className="size-4" />
                    </PromptInputButton>
                </TooltipDisabledReason>
            </span>
        </>
    )
}

// A line of a queue of two or more, dragged up or down to change the order they leave in: from its
// grip or anywhere on its text, with the mouse once it has moved a few pixels, a finger once it has
// held the line a moment (so a swipe still scrolls the list), or the keyboard.
function SortableQueuedRow({ item, index, ...rowProps }: { item: QueuedMessage; index: number } & Pick<QueuedMessagePillProps, 'busy' | 'pending' | 'onSendNow' | 'onRemove'>) {
    const t = useTranslations('chat.queued')
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: rowProps.pending, transition: SORT_TRANSITION, attributes: { roleDescription: t('reorderRole') } })
    return (
        <li
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            {...attributes}
            {...listeners}
            className={cn('relative flex h-7 touch-manipulation items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', rowProps.pending ? 'cursor-default' : 'cursor-grab', isDragging && 'z-10 cursor-grabbing bg-background/90 [&_*]:cursor-grabbing')}
        >
            {index > 0 && !isDragging && <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-border/70" style={{ maskImage: SEPARATOR_FADE, WebkitMaskImage: SEPARATOR_FADE }} />}
            <GripVerticalIcon aria-hidden className="relative size-3 shrink-0 text-muted-foreground/60" />
            <QueuedRow item={item} first={index === 0} {...rowProps} />
        </li>
    )
}

function SortableQueue({ items, onMove, ...rowProps }: Pick<QueuedMessagePillProps, 'items' | 'busy' | 'pending' | 'onSendNow' | 'onRemove' | 'onMove'>) {
    const t = useTranslations('chat.queued')
    const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 3 } }), useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }))
    // The same id on the server and in the browser: dnd-kit counts its own otherwise, and they differ.
    const id = useId()
    const ids = useMemo(() => items.map(item => item.id), [items])

    const announcements = useMemo<Announcements>(() => {
        const position = (target: UniqueIdentifier | undefined) => ({ position: ids.indexOf(String(target)) + 1, count: ids.length })
        return {
            onDragStart: ({ active }) => t('reorderPicked', position(active.id)),
            onDragOver: ({ over }) => (over ? t('reorderMoved', position(over.id)) : undefined),
            onDragEnd: ({ over }) => (over ? t('reorderDropped', position(over.id)) : t('reorderCancelled')),
            onDragCancel: () => t('reorderCancelled'),
        }
    }, [ids, t])

    const onDragEnd = ({ active, over }: DragEndEvent) => {
        if (over && active.id !== over.id) onMove(String(active.id), String(over.id))
    }

    return (
        <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} modifiers={[alongTheList]} onDragEnd={onDragEnd} accessibility={{ announcements, screenReaderInstructions: { draggable: t('reorderInstructions') } }}>
            <SortableContext items={ids} strategy={verticalListSortingStrategy}>
                <ul className="flex flex-col">
                    {items.map((item, index) => (
                        <SortableQueuedRow key={item.id} item={item} index={index} {...rowProps} />
                    ))}
                </ul>
            </SortableContext>
        </DndContext>
    )
}

// Strip clipped over the composer while messages wait behind the run in flight. Same shape as the
// subscription CTA clipped under it, mirrored: stripes densest on the outer edge, and opening
// through grid rows rather than height so nothing has to be measured. One message keeps the single
// line; more get a header and a row each, in sending order, dragged to change it, and past three
// rows the list scrolls with the row cut by the max height under the fade. It sits outside PromptInput, so it carries the
// tooltip provider its buttons used to inherit.
export function QueuedMessagePill({ items, busy, pending, onSendNow, onRemove, onMove, onClear }: QueuedMessagePillProps) {
    const t = useTranslations('chat.queued')
    // The strip keeps rendering its last messages while it collapses, otherwise removing the last one
    // empties the line before the row has finished closing.
    const [lastItems, setLastItems] = useState(items)
    if (items.length > 0 && items !== lastItems) setLastItems(items)

    const shown = items.length > 0 ? items : lastItems
    const rowProps = { busy, pending, onSendNow, onRemove }

    return (
        <TooltipProvider>
            <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', items.length > 0 ? '-mb-px grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden">
                    <div className="relative mx-2 rounded-t-lg border-x border-t border-input bg-input/30 px-2 pt-1 pb-1.5">
                        <Stripes className="rounded-t-lg" />
                        {shown.length <= 1 ? (
                            shown[0] && (
                                <div className="relative flex items-center gap-2">
                                    <Badge className="relative shrink-0" tone="brand" size="xs" leading={<ClockIcon className="size-3" />}>
                                        {t('badge')}
                                    </Badge>
                                    <QueuedRow item={shown[0]} first {...rowProps} />
                                </div>
                            )
                        ) : (
                            <div className="relative flex flex-col">
                                <div className="flex h-7 items-center gap-2">
                                    <Badge className="shrink-0" tone="brand" size="xs" leading={<ClockIcon className="size-3" />}>
                                        {t('badgeCount', { count: shown.length })}
                                    </Badge>
                                    <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{t('order')}</span>
                                    <TooltipDisabledReason reason={pending ? t('stopping') : undefined} className="shrink-0">
                                        <button type="button" aria-label={t('clearLabel')} disabled={pending} onClick={onClear} className="rounded px-1.5 py-0.5 text-muted-foreground text-xs hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50">
                                            {t('clear')}
                                        </button>
                                    </TooltipDisabledReason>
                                </div>
                                <ScrollFade className="max-h-[6.75rem]" fadeSize={28}>
                                    <SortableQueue items={shown} onMove={onMove} {...rowProps} />
                                </ScrollFade>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </TooltipProvider>
    )
}
