'use client'

import { shortRelativeTime } from '@rerun/i18n/format'
import { AgentBuddy } from '@rerun/ui/iso-grid'
import { Button, Icon, Skeleton, StatusDot } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { usePrefersReducedMotion } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ComponentType, type FocusEvent, type FormEvent, type PointerEvent, type ReactNode } from 'react'

import { useGlanceRequest, type GlanceRequest } from '@/components/coworker-glance/useGlanceRequest'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import { Input } from '@/components/ui/input'
import { StepDots } from '@/components/ui/step-dots'
import type { InboxItem } from '@/hooks/useInboxItems'
import type { IsoAgent } from '@/lib/board/types'
import { ArrowRightIcon, ArrowUpIcon, BellIcon, CheckCircle2Icon, InfoIcon, LinkIcon, MessageCircleQuestionIcon, ShieldCheckIcon, TriangleAlertIcon } from '@/lib/icons'
import { isTypingTarget } from '@/lib/typing-target'
import { cn } from '@/lib/utils'
import type { CoworkerPreview } from '@/stores/coworker-previews.store'

// What it does or did last, said when nothing waits on the reader.
export type GlanceActivity = { state: 'working' | 'rest' | 'asleep' | 'paused'; text: string | null; at: string | null }

/** `machineAway`: the workspace's machine sleeps, and every coworker with it. */
export function glanceActivityState(agent: Pick<IsoAgent, 'status' | 'disabledAt'>, machineAway = false): GlanceActivity['state'] {
    if (machineAway) return 'asleep'
    if (agent.disabledAt) return 'paused'
    if (agent.status === 'working') return 'working'
    return agent.status === 'offline' ? 'asleep' : 'rest'
}

type GlanceHandlers = {
    onOpenItem: (item: InboxItem) => void
    onMarkRead?: (item: InboxItem) => void
}

export type CoworkerGlanceProps = GlanceHandlers & {
    agentId: string
    name: string
    // The Chief of Staff's orb, or a white label portrait: who it is, at the given size.
    avatar?: (size: number) => ReactNode
    items: readonly InboxItem[]
    activity: GlanceActivity
    onOpenChat: () => void
}

const OPEN_DELAY_MS = 400
const CLOSE_DELAY_MS = 120

// A request blocks the coworker, an error stopped it, a mention and a finished run only wait to be read.
const URGENCY: Record<string, number> = { awaiting_approval: 0, awaiting_question: 0, awaiting_connector: 0, waiting_human: 0, awaiting_ack: 1, error: 1, mentioned: 2, done: 3 }

function byUrgency(items: readonly InboxItem[]): InboxItem[] {
    const at = (item: InboxItem) => (item.updatedAt ? Date.parse(item.updatedAt) : 0)
    return [...items].sort((a, b) => (URGENCY[a.status] ?? 1) - (URGENCY[b.status] ?? 1) || at(b) - at(a))
}

// The tile's own colours and marks: orange while it waits on the reader, red on an error, the brand for
// what only waits to be read. The inbox's palette (a cyan question, a yellow approval) would contradict it.
const WAITS = { color: 'text-attention', beam: 'orange' } as const
const LOOK: Record<GlanceKind, { icon: ComponentType<{ className?: string }>; color: string; beam: 'orange' | 'red' | 'brand' }> = {
    question: { icon: MessageCircleQuestionIcon, ...WAITS },
    waiting: { icon: MessageCircleQuestionIcon, ...WAITS },
    approval: { icon: ShieldCheckIcon, ...WAITS },
    connector: { icon: LinkIcon, ...WAITS },
    headsUp: { icon: InfoIcon, ...WAITS },
    error: { icon: TriangleAlertIcon, color: 'text-destructive', beam: 'red' },
    mention: { icon: BellIcon, color: 'text-brand-text', beam: 'brand' },
    done: { icon: CheckCircle2Icon, color: 'text-brand-text', beam: 'brand' },
}
const lookOf = (item: InboxItem) => LOOK[kindOf(item)]

// What the glances of a workspace read: one inbox for every tile, each taking its coworker's share.
export type GlanceSource = GlanceHandlers & {
    itemsOf: (agentId: string) => readonly InboxItem[]
    onOpenChat: (agentId: string) => void
}

const GlanceContext = createContext<GlanceSource | null>(null)

export function CoworkerGlanceProvider({ value, children }: { value: GlanceSource; children: ReactNode }) {
    return <GlanceContext.Provider value={value}>{children}</GlanceContext.Provider>
}

function glanceProps(source: GlanceSource, agent: { id: string; name: string; avatar?: (size: number) => ReactNode }, activity: GlanceActivity): CoworkerGlanceProps {
    return {
        agentId: agent.id,
        name: agent.name,
        avatar: agent.avatar,
        items: source.itemsOf(agent.id),
        activity,
        onOpenItem: source.onOpenItem,
        onMarkRead: source.onMarkRead,
        onOpenChat: () => source.onOpenChat(agent.id),
    }
}

/** A coworker's glance, given who it is and what it does: null outside a workspace that offers glances. */
export function useCoworkerGlance(agent: { id: string; name: string; avatar?: (size: number) => ReactNode }, activity: GlanceActivity): CoworkerGlanceProps | null {
    const source = useContext(GlanceContext)
    return source ? glanceProps(source, agent, activity) : null
}

/** The board's glance: what `renderTileHover` of the grid draws above a coworker, nothing outside a workspace that offers glances. */
export function useTileGlance(agents: readonly IsoAgent[], previews: Readonly<Record<string, CoworkerPreview>>): ((tileId: string) => ReactNode) | undefined {
    const source = useContext(GlanceContext)
    return useMemo(() => {
        if (!source) return undefined
        return function renderTileGlance(tileId: string) {
            const agent = agents.find(candidate => candidate.id === tileId)
            if (!agent) return null
            const preview = previews[agent.id]
            const props = glanceProps(source, agent, { state: glanceActivityState(agent), text: preview?.title || null, at: preview?.updatedAt ?? null })
            return <CoworkerGlanceCard {...props} />
        }
    }, [source, agents, previews])
}

// A pointer that comes from a menu the tile opened in a portal is not on the tile: React walks it up the tile all the same.
const keepOffMenus = (event: PointerEvent<HTMLElement>) => {
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) event.preventDefault()
}

// The trigger opens on focus too: a menu handing the focus back, or a tap on a touch screen, would open it.
const noFocusOpen = (event: FocusEvent) => event.preventDefault()

/**
 * Kept under the mouse a moment, a coworker shows what waits on the reader: on the right of its tile in the list,
 * above it on the board. Never on focus nor on a touch screen; `suppressed` while a menu of the tile is open.
 */
export function CoworkerGlanceHover({ side, suppressed = false, children, ...card }: CoworkerGlanceProps & { side: 'right' | 'top'; suppressed?: boolean; children: ReactNode }) {
    const [open, setOpen] = useState(false)
    // Closed for good by a menu of the tile, not only hidden behind it: it opens again on the next hover.
    const [wasSuppressed, setWasSuppressed] = useState(suppressed)
    if (suppressed !== wasSuppressed) {
        setWasSuppressed(suppressed)
        if (suppressed) setOpen(false)
    }
    return (
        <HoverCard openDelay={OPEN_DELAY_MS} closeDelay={CLOSE_DELAY_MS} open={open && !suppressed} onOpenChange={next => setOpen(next && !suppressed)}>
            <HoverCardTrigger asChild onPointerEnter={keepOffMenus} onFocus={noFocusOpen}>
                {children}
            </HoverCardTrigger>
            <HoverCardContent side={side} align={side === 'right' ? 'start' : 'center'} sideOffset={8} collisionPadding={12} className="w-auto p-0">
                <CoworkerGlanceCard {...card} />
            </HoverCardContent>
        </HoverCard>
    )
}

export function CoworkerGlanceCard(props: CoworkerGlanceProps) {
    const items = useMemo(() => byUrgency(props.items), [props.items])
    if (items.length === 0) return <CalmGlance {...props} />
    return <PagerGlance {...props} items={items} />
}

const SLIDE_PX = 24
const SLIDE_EASE = [0.22, 1, 0.36, 1] as const

// The card shown is followed by its id: a card settled leaves the list under it, and the one being read
// must not slide away. Gone itself, its place is kept.
type Step = { id: string | null; index: number; direction: number }

function positionOf(step: Step, items: readonly InboxItem[]): number {
    const found = step.id === null ? -1 : items.findIndex(item => item.id === step.id)
    return found !== -1 ? found : Math.min(step.index, items.length - 1)
}

// One thing at a time, the most urgent first, answered in place; the dots of the HITL cards, the arrows of
// the keyboard or a click step to the next.
function PagerGlance({ items, onOpenItem, onMarkRead, ...props }: CoworkerGlanceProps) {
    const t = useTranslations('workspaceView.glance')
    const reducedMotion = usePrefersReducedMotion()
    const [step, setStep] = useState<Step>({ id: null, index: 0, direction: 1 })
    const [handled, setHandled] = useState<ReadonlySet<string>>(new Set())
    const shownIndex = positionOf(step, items)
    const current = items[shownIndex]
    const { direction } = step
    const go = useCallback(
        (to: number) => {
            if (to < 0 || to >= items.length) return
            setStep(previous => {
                const from = positionOf(previous, items)
                return to === from ? previous : { id: items[to].id, index: to, direction: to > from ? 1 : -1 }
            })
        },
        [items]
    )
    useStepKeys(shownIndex, items.length, go)

    // Answered here, a card is marked on its dot and the next one still waiting comes in.
    const handle = (item: InboxItem) => {
        const next = new Set(handled).add(item.id)
        setHandled(next)
        const waiting = items.findIndex((candidate, at) => at > shownIndex && !next.has(candidate.id))
        if (waiting !== -1) go(waiting)
    }
    const markRead = onMarkRead
        ? (item: InboxItem) => {
              onMarkRead(item)
              handle(item)
          }
        : undefined

    const slide = reducedMotion ? { enter: { opacity: 0 }, center: { opacity: 1 }, exit: { opacity: 0 } } : { enter: (d: number) => ({ opacity: 0, x: d * SLIDE_PX }), center: { opacity: 1, x: 0 }, exit: (d: number) => ({ opacity: 0, x: -d * SLIDE_PX }) }

    return (
        <div className="flex w-80 max-w-[calc(100vw-24px)] flex-col">
            <div className="relative overflow-hidden">
                <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                    <motion.div key={current.id} custom={direction} variants={slide} initial="enter" animate="center" exit="exit" transition={{ duration: reducedMotion ? 0.12 : 0.22, ease: SLIDE_EASE }} className="flex min-h-40 flex-col gap-2.5 p-3">
                        <ItemHeader item={current} />
                        <ItemBody item={current} name={props.name} onSettled={() => handle(current)} onMarkRead={markRead} />
                    </motion.div>
                </AnimatePresence>
            </div>
            <div className="flex min-h-10 items-center gap-2 border-t border-border/60 px-2 py-1.5">
                {items.length > 1 && <StepDots count={items.length} current={shownIndex} answered={items.map(item => handled.has(item.id))} onSelect={go} />}
                <Button type="button" size="sm" variant="ghost" className="ms-auto" onClick={() => onOpenItem(current)}>
                    {t('openChat')}
                </Button>
            </div>
        </div>
    )
}

// Left and right step through the cards, Home and End jump to the ends, as long as no field is being typed in nor another control took the key.
function useStepKeys(index: number, total: number, go: (to: number) => void) {
    useEffect(() => {
        if (total < 2) return
        const onKey = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || isTypingTarget(event.target)) return
            const forward = document.documentElement.dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight'
            const backward = forward === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight'
            const to = event.key === forward || event.key === 'ArrowDown' ? index + 1 : event.key === backward || event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? total - 1 : null
            if (to === null) return
            event.preventDefault()
            go(to)
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
    }, [index, total, go])
}

function CalmGlance({ agentId, name, avatar, activity, onOpenChat }: CoworkerGlanceProps) {
    return (
        <div className="flex w-72 max-w-[calc(100vw-24px)] items-center gap-2.5 p-3">
            <Face agentId={agentId} name={name} avatar={avatar} size={32} />
            <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium text-foreground">{name}</div>
                <ActivityLine activity={activity} />
            </div>
            <OpenChat onOpenChat={onOpenChat} />
        </div>
    )
}

// What the card is about: its kind, the conversation it comes from and when. The coworker is the one under
// the pointer, it needs no name here.
function ItemHeader({ item }: { item: InboxItem }) {
    const locale = useLocale()
    const look = lookOf(item)
    return (
        <div className="flex items-center gap-2.5">
            <Icon size="sm" icon={look.icon} tone={look.beam} glyphClassName={look.color} aria-hidden />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                    <KindLabel item={item} />
                    {item.updatedAt && <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{shortRelativeTime(item.updatedAt, locale)}</span>}
                </div>
                <div className="truncate text-sm font-medium text-foreground">{item.title}</div>
            </div>
        </div>
    )
}

function KindLabel({ item }: { item: InboxItem }) {
    const t = useTranslations('workspaceView.glance')
    return <span className={cn('text-xs font-medium', lookOf(item).color)}>{t(`kind.${kindOf(item)}`)}</span>
}

// What the card says: the words its entry came with, else what the request asks in its conversation (the
// Chief of Staff's requests come without words). The title above names the conversation, never repeated here.
function ItemBody({ item, name, onSettled, onMarkRead }: { item: InboxItem; name: string; onSettled: () => void; onMarkRead?: (item: InboxItem) => void }) {
    const { prompt, reading, request } = useGlanceRequest(item, onSettled)
    const text = item.message ?? prompt
    return (
        <>
            {text ? <p className="line-clamp-5 text-sm leading-5 text-foreground">{text}</p> : reading && <Skeleton className="h-4 w-3/4" />}
            <div className="mt-auto pt-0.5">
                <ItemActions item={item} name={name} request={request} onMarkRead={onMarkRead} />
            </div>
        </>
    )
}

// What settles the card in place, on the right; its conversation opens from the footer.
function ItemActions({ item, name, request, onMarkRead }: { item: InboxItem; name: string; request: GlanceRequest | null; onMarkRead?: (item: InboxItem) => void }) {
    const t = useTranslations('workspaceView.glance')
    const tPeek = useTranslations('notifications.inbox.peek')
    const [text, setText] = useState('')
    const kind = kindOf(item)
    const readable = kind === 'error' || kind === 'done' || kind === 'mention' || kind === 'headsUp'
    const held = !request?.ready || request.sending
    const submit = async (event: FormEvent) => {
        event.preventDefault()
        const reply = text.trim()
        if (!reply || !request || held) return
        if (await request.reply(reply)) setText('')
    }

    if (!request && !(readable && onMarkRead)) return null
    const notice = request?.notice && (
        <p role="alert" className="text-xs text-destructive">
            {request.notice === 'busy' ? tPeek('busy', { agent: name }) : tPeek('failed')}
        </p>
    )
    const row = (
        <div className="flex flex-wrap items-center justify-end gap-2">
            {request?.form === 'reply' && (
                <Button type="submit" size="sm" disabled={held || !text.trim()}>
                    {t('send')}
                    <ArrowUpIcon className="size-3.5" />
                </Button>
            )}
            {request?.form === 'decide' && (
                <>
                    <Button size="sm" variant="outline" disabled={held} onClick={() => request.decide('decline')}>
                        {t('action.decline')}
                    </Button>
                    <Button size="sm" disabled={held} onClick={() => request.decide('approve')}>
                        {t('action.approve')}
                    </Button>
                </>
            )}
            {!request && onMarkRead && (
                <Button size="sm" variant="outline" onClick={() => onMarkRead(item)}>
                    {t('action.markRead')}
                </Button>
            )}
        </div>
    )
    if (request?.form !== 'reply')
        return (
            <div className="flex flex-col gap-2">
                {notice}
                {row}
            </div>
        )
    return (
        <form onSubmit={event => void submit(event)} className="flex flex-col gap-2">
            <Input value={text} onChange={event => setText(event.target.value)} disabled={request.sending} placeholder={t('replyTo', { name })} aria-label={t('replyTo', { name })} className="h-8 text-[13px]" />
            {notice}
            {row}
        </form>
    )
}

function ActivityLine({ activity }: { activity: GlanceActivity }) {
    const t = useTranslations('workspaceView.glance')
    const tLine = useTranslations('workspaceView.line')
    const locale = useLocale()
    const when = activity.at ? shortRelativeTime(activity.at, locale) : null
    const line = activity.state === 'working' ? (activity.text ? t('working', { detail: activity.text }) : tLine('working')) : activity.state === 'asleep' ? t('asleep') : activity.state === 'paused' ? t('paused') : activity.text ? t('last', { detail: activity.text }) : t('nothing')
    return (
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {activity.state === 'working' && <StatusDot tone="success" pulse />}
            <span className="min-w-0 flex-1 truncate">{line}</span>
            {when && <span className="shrink-0 tabular-nums">{when}</span>}
        </div>
    )
}

function OpenChat({ onOpenChat }: { onOpenChat: () => void }) {
    const t = useTranslations('workspaceView.glance')
    return (
        <Button type="button" size="icon-sm" variant="ghost" aria-label={t('openChat')} onClick={onOpenChat}>
            <ArrowRightIcon className="size-3.5 rtl:rotate-180" />
        </Button>
    )
}

function Face({ agentId, name, avatar, size }: { agentId: string; name: string; avatar?: (size: number) => ReactNode; size: number }) {
    return (
        <span className="flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
            {avatar ? avatar(size) : <AgentBuddy agentId={agentId} name={name} size={size} animated={false} facing="right" />}
        </span>
    )
}

type GlanceKind = 'question' | 'approval' | 'connector' | 'headsUp' | 'error' | 'mention' | 'done' | 'waiting'

function kindOf(item: InboxItem): GlanceKind {
    switch (item.status) {
        case 'awaiting_question':
            return 'question'
        case 'awaiting_approval':
            return 'approval'
        case 'awaiting_connector':
            return 'connector'
        case 'awaiting_ack':
            return 'headsUp'
        case 'error':
            return 'error'
        case 'mentioned':
            return 'mention'
        case 'done':
            return 'done'
        default:
            return 'waiting'
    }
}
