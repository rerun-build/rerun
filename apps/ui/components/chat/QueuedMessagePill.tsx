'use client'

import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type Announcements, type DragEndEvent, type UniqueIdentifier } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PromptInputButton } from '@/components/ai-elements/prompt-input'
import { QueuedMessageEditor } from '@/components/chat/QueuedMessageEditor'
import { TooltipDisabledReason, TooltipProvider } from '@/components/ui/tooltip'
import { useModKeyLabel } from '@/hooks/useModKeyLabel'
import { useEnterKey } from '@/lib/chat/enter-key'
import { queuedPreview, type QueuedMessage } from '@/lib/chat/queued-message'
import { alongTheAxis } from '@/lib/dnd'
import { ClockIcon, CornerDownLeftIcon, GripVerticalIcon, PaperclipIcon, PencilIcon, XIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { editableText } from '@rerun/contracts'
import { clippedWhileMoving, cssBezier, DURATION, EASE, MOTION } from '@rerun/ui/motion'
import { Badge, ScrollFade, Stripes } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useId, useMemo, useState, type RefObject, type SyntheticEvent } from 'react'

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
    /** The message being rewritten: it keeps its place, and nothing behind it leaves before it does. */
    editingId?: string | null
    /** The words of that edit so far (see QueuedMessageEditor). */
    editDraftRef?: RefObject<string | null>
    onEdit?: (id: string) => void
    onSaveEdit?: (id: string, text: string) => void
    onCancelEdit?: () => void
    /** The field has closed, saved or not: the focus it held has to go somewhere. */
    onEditClosed?: () => void
}

type RowActions = Pick<QueuedMessagePillProps, 'busy' | 'pending' | 'onSendNow' | 'onRemove' | 'editingId' | 'editDraftRef' | 'onEdit' | 'onSaveEdit' | 'onCancelEdit' | 'onEditClosed'>

// A line at rest stays light: what it reveals takes no room until the pointer or the keyboard is on it.
// A finger has no hover, so a touch screen always shows it.
const REVEALED = 'flex shrink-0 items-center overflow-hidden transition-[max-width,margin,opacity] ease-standard duration-(--motion-fast) -ms-2 max-w-0 opacity-0 group-hover/queued:ms-0 group-hover/queued:max-w-8 group-hover/queued:opacity-100 group-focus-visible/queued:ms-0 group-focus-visible/queued:max-w-8 group-focus-visible/queued:opacity-100 focus-within:ms-0 focus-within:max-w-8 focus-within:opacity-100 pointer-coarse:ms-0 pointer-coarse:max-w-8 pointer-coarse:opacity-100'

const UNFOLD = clippedWhileMoving(MOTION.collapse)

/** `first`: the message ⌘↵ sends from an empty composer during a run, whose tooltip then shows the shortcut (unless Enter starts a new line, where ⌘↵ queues). */
type RowProps = { item: QueuedMessage; first: boolean } & RowActions

function QueuedRow({ item, first, busy, pending, onSendNow, onRemove, editingId, onEdit }: RowProps) {
    const t = useTranslations('chat.queued')
    const tActions = useTranslations('chat.messageActions')
    const mod = useModKeyLabel()
    const enterKey = useEnterKey()
    const preview = queuedPreview(item.text)
    // A disabled button emits no hover of its own, so the reason has to come from the wrapper.
    const waiting = pending ? t('stopping') : undefined
    const uneditable = waiting ?? (editableText(item.text) ? undefined : tActions('voiceNotEditable'))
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
            {/* One edit at a time: opening another would drop the words of the one under way. */}
            {onEdit && !editingId && (
                <span className={REVEALED} onMouseDown={keepToButton} onTouchStart={keepToButton} onKeyDown={keepToButton}>
                    <TooltipDisabledReason reason={uneditable} className="relative shrink-0">
                        <PromptInputButton className="relative" tooltip={uneditable ? undefined : t('edit')} aria-label={t('editLabel')} disabled={!!uneditable} onClick={() => onEdit(item.id)}>
                            <PencilIcon className="size-3.5" />
                        </PromptInputButton>
                    </TooltipDisabledReason>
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

function QueuedBadge({ label }: { label: string }) {
    return (
        <Badge className="relative shrink-0" tone="brand" size="xs" leading={<ClockIcon className="size-3" />}>
            {label}
        </Badge>
    )
}

// The line and its field share one cell, so the height follows from one to the other both ways.
function QueuedLine(props: RowProps & { alone: boolean }) {
    const t = useTranslations('chat.queued')
    const { item, first, busy, editingId, editDraftRef, onSaveEdit, onCancelEdit, onEditClosed, alone } = props
    const editing = editingId === item.id
    return (
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] items-start">
            <AnimatePresence initial={false}>
                {editing ? (
                    <motion.div key="editor" {...UNFOLD} className="relative col-start-1 row-start-1 min-w-0" onMouseDown={keepToButton} onTouchStart={keepToButton} onKeyDown={keepToButton}>
                        <QueuedMessageEditor
                            text={item.text}
                            leavesOnSave={first && !busy}
                            draftRef={editDraftRef}
                            onSave={text => {
                                onSaveEdit?.(item.id, text)
                                onEditClosed?.()
                            }}
                            onCancel={() => {
                                onCancelEdit?.()
                                onEditClosed?.()
                            }}
                        />
                    </motion.div>
                ) : (
                    <motion.div key="line" {...MOTION.fade} className="relative col-start-1 row-start-1 flex h-7 min-w-0 items-center gap-2">
                        {alone ? <QueuedBadge label={t('badge')} /> : <GripVerticalIcon aria-hidden className="relative size-3 shrink-0 text-muted-foreground/60" />}
                        <QueuedRow {...props} />
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    )
}

// A line of a queue of two or more, dragged up or down to change the order they leave in: from its
// grip or anywhere on its text, with the mouse once it has moved a few pixels, a finger once it has
// held the line a moment (so a swipe still scrolls the list), or the keyboard. Alone, it has nowhere to go.
function SortableQueuedRow({ item, index, alone, ...rowProps }: { item: QueuedMessage; index: number; alone: boolean } & RowActions) {
    const t = useTranslations('chat.queued')
    // While a message is rewritten its line is taller than the others, and the order holds still. The lines
    // then drop the attributes of a drag: `aria-disabled` would turn the field off for a screen reader.
    const fixed = alone || !!rowProps.editingId
    const still = fixed || rowProps.pending
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, disabled: still, transition: SORT_TRANSITION, attributes: { roleDescription: t('reorderRole') } })
    return (
        <li
            ref={setNodeRef}
            style={{ transform: CSS.Translate.toString(transform), transition }}
            {...(fixed ? undefined : { ...attributes, ...listeners })}
            className={cn('group/queued relative flex min-h-7 touch-manipulation items-center gap-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', still ? 'cursor-default' : 'cursor-grab', isDragging && 'z-10 cursor-grabbing bg-background/90 [&_*]:cursor-grabbing')}
        >
            {index > 0 && !isDragging && <span aria-hidden className="absolute inset-x-0 top-0 h-px bg-border/70" style={{ maskImage: SEPARATOR_FADE, WebkitMaskImage: SEPARATOR_FADE }} />}
            <QueuedLine item={item} first={index === 0} alone={alone} {...rowProps} />
        </li>
    )
}

function SortableQueue({ items, onMove, ...rowProps }: Pick<QueuedMessagePillProps, 'items' | 'onMove'> & RowActions) {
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
                        <SortableQueuedRow key={item.id} item={item} index={index} alone={items.length === 1} {...rowProps} />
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
// rows the list scrolls with the row cut by the max height under the fade. It is one list from the first
// message on: a line being rewritten keeps its field, and the caret in it, as the others come and go. It sits outside PromptInput, so it carries the
// tooltip provider its buttons used to inherit.
export function QueuedMessagePill({ items, busy, pending, onSendNow, onRemove, onMove, onClear, editingId = null, editDraftRef, onEdit, onSaveEdit, onCancelEdit, onEditClosed }: QueuedMessagePillProps) {
    const t = useTranslations('chat.queued')
    // The strip keeps rendering its last messages while it collapses, otherwise removing the last one
    // empties the line before the row has finished closing.
    const [lastItems, setLastItems] = useState(items)
    if (items.length > 0 && items !== lastItems) setLastItems(items)

    const shown = items.length > 0 ? items : lastItems
    const rowProps = { busy, pending, onSendNow, onRemove, editingId, editDraftRef, onEdit, onSaveEdit, onCancelEdit, onEditClosed }
    const several = shown.length > 1
    const held = !!editingId && shown[0]?.id === editingId

    return (
        <TooltipProvider>
            <div className={cn('grid transition-[grid-template-rows] duration-300 ease-out', items.length > 0 ? '-mb-px grid-rows-[1fr]' : 'grid-rows-[0fr]')}>
                <div className="overflow-hidden">
                    <div className="relative mx-2 rounded-t-lg border-x border-t border-input bg-input/30 px-2 pt-1 pb-1.5">
                        <Stripes className="rounded-t-lg" />
                        <AnimatePresence initial={false}>
                            {(several || !!editingId) && (
                                <motion.div key="header" {...UNFOLD} className="relative">
                                    <div className="flex h-7 items-center gap-2">
                                        <QueuedBadge label={several ? t('badgeCount', { count: shown.length }) : t('badge')} />
                                        <span className="min-w-0 flex-1 truncate text-muted-foreground text-xs">{held ? t('held') : several ? t('order') : null}</span>
                                        {several && (
                                            <TooltipDisabledReason reason={pending ? t('stopping') : undefined} className="shrink-0">
                                                <button type="button" aria-label={t('clearLabel')} disabled={pending} onClick={onClear} className="rounded px-1.5 py-0.5 text-muted-foreground text-xs hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-50">
                                                    {t('clear')}
                                                </button>
                                            </TooltipDisabledReason>
                                        )}
                                    </div>
                                </motion.div>
                            )}
                        </AnimatePresence>
                        {shown.length > 0 && (
                            <ScrollFade className={cn('relative transition-[max-height] ease-standard duration-(--motion-slow)', editingId ? 'max-h-80' : 'max-h-[6.75rem]')} fadeSize={editingId ? 0 : 28}>
                                <SortableQueue items={shown} onMove={onMove} {...rowProps} />
                            </ScrollFade>
                        )}
                    </div>
                </div>
            </div>
        </TooltipProvider>
    )
}
