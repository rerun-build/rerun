'use client'

import { shortRelativeTime } from '@rerun/i18n/format'
import { coworkerDetail, coworkerLine, coworkerNeedsYou, coworkerState, type CoworkerState, type MachineTransition, type ThreadActivity } from '@rerun/contracts'
import { CoworkerFace, useCoworkerPortraits } from '@rerun/ui/inbox'
import type { BuddyAct } from '@rerun/ui/iso-grid'
import { MOTION, TRANSITION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useEffect, useState, type ReactNode } from 'react'

import { CoworkerGlanceHover, glanceActivityState, useCoworkerGlance } from '@/components/coworker-glance/CoworkerGlance'
import { LiveActivityLabel, useLivePhase } from '@/components/agent/LiveActivityLabel'
import { CONTEXT_KIT, CoworkerMenuItems, DROPDOWN_KIT, type CoworkerMenuActions } from '@/components/agent/CoworkerMenuItems'
import { CoworkerStateChip } from '@/components/workspace-view/CoworkerStateChip'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuContent, ContextMenuTrigger } from '@/components/ui/context-menu'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { IsoAgent } from '@/lib/board/types'
import { EllipsisIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { CoworkerPreview } from '@/stores/coworker-previews.store'

type CoworkerTileProps = {
    agent: IsoAgent
    preview: CoworkerPreview | undefined
    // The person reading: their own last message reads "You: …".
    viewerId: string | null
    selected: boolean
    // A run finished that nobody has opened yet.
    unseen: boolean
    // How many runs finished unopened.
    unseenCount?: number
    onOpen: () => void
    actions: CoworkerMenuActions
    // `large`: the phone's list, at the sizes of the iOS and Android app.
    size?: 'compact' | 'large'
    // Who it is, when its kind is not drawn as a buddy (the Chief of Staff's orb), at the tile's size.
    avatar?: (size: number) => ReactNode
    // The workspace's machine is away: every coworker sleeps, and the line says why.
    machine?: MachineTransition | null
    // What it does right now, left out while nobody knows: the line then names its conversation.
    activity?: ThreadActivity
}

// What its face plays, and in a white label workspace the ring of its picture, as its card does. A result
// not opened yet is no longer something it does; a paused coworker sleeps, a result waiting or not.
const ACT_OF: Record<CoworkerState, BuddyAct> = { working: 'working', waiting: 'waiting', error: 'error', done: 'rest', rest: 'rest', asleep: 'asleep', paused: 'asleep' }

const ARRIVAL_MS = 1600

// True for a moment once the coworker starts waiting on the person while its tile is on screen: a wash
// says which one just arrived. A tile that mounts already waiting has nothing to announce.
function useArrival(waiting: boolean): boolean {
    const [wasWaiting, setWasWaiting] = useState(waiting)
    const [arrived, setArrived] = useState(false)
    if (waiting !== wasWaiting) {
        setWasWaiting(waiting)
        setArrived(waiting)
    }
    useEffect(() => {
        if (!arrived) return
        const timer = setTimeout(() => setArrived(false), ARRIVAL_MS)
        return () => clearTimeout(timer)
    }, [arrived])
    return arrived
}

function CoworkerActivity({ agentId, label }: { agentId: string; label: string }) {
    return <LiveActivityLabel phase={useLivePhase(agentId)} label={label} />
}

/** One coworker in the Simple view's list: its buddy, its name, when it last spoke, and one line that starts with a chip for where it stands. */
export function CoworkerTile({ agent, preview, viewerId, selected, unseen, unseenCount = unseen ? 1 : 0, onOpen, actions, size = 'compact', avatar, machine = null, activity }: CoworkerTileProps) {
    const t = useTranslations('workspaceView')
    const tMachine = useTranslations('layout.machineState.tile')
    const locale = useLocale()
    const paused = !!agent.disabledAt
    const state = machine ? 'asleep' : coworkerState(agent.status, paused, unseenCount > 0)
    const lastMessage = preview?.lastMessage ? { text: preview.lastMessage.text, mine: preview.lastMessage.from === 'user' && preview.lastMessage.authorId === viewerId } : null
    const subject = { status: agent.status, paused, description: agent.description, latest: preview ? { ...preview, lastMessage } : null }
    // The conversation it is in, whatever it is doing: what its glance reads.
    const detail = coworkerDetail(subject, 'working', t)
    const large = size === 'large'

    // The state is said once, in the chip; the line is always the muted detail.
    const lineText = machine ? tMachine(machine) : coworkerDetail(subject, state, t)
    const live = state === 'working' ? activity : undefined
    const bold = coworkerNeedsYou(state)
    const whiteLabel = useCoworkerPortraits() !== null
    const avatarSize = large ? 48 : 36
    // Framed on its block, the face fills its square: a little smaller than the slot, it keeps the iso buddy's weight.
    const faceSize = large ? 44 : 34
    const [menuOpen, setMenuOpen] = useState(false)
    const arrived = useArrival(state === 'waiting')
    const glance = useCoworkerGlance({ id: agent.id, name: agent.name, avatar }, { state: glanceActivityState(agent, !!machine), text: state === 'working' ? detail || coworkerLine(subject, t).text : detail, at: preview?.updatedAt ?? null })

    const tile = (
        <TileMenu agent={agent} actions={actions} onOpenChange={setMenuOpen}>
            <div data-glide-row={selected || large ? undefined : ''} className={cn('group relative isolate flex items-center rounded-lg transition-colors', selected ? 'text-accent-foreground' : large && 'hover:bg-accent')}>
                {/* One chip for the whole list: it glides from the coworker left to the one opened. */}
                {selected && <motion.span aria-hidden layoutId="coworker-selection" transition={TRANSITION.base} className="absolute inset-0 -z-10 rounded-lg bg-shell-selected shadow-shell-selected" />}
                <AnimatePresence>{arrived && <motion.span key="arrival" aria-hidden {...MOTION.fade} className="absolute inset-0 -z-10 rounded-lg bg-attention/12" />}</AnimatePresence>
                <button type="button" onClick={onOpen} aria-current={selected ? 'true' : undefined} className={cn('flex min-w-0 flex-1 items-center text-start', large ? 'gap-4 py-[17px] pe-12 ps-5' : 'gap-3 py-2.5 pe-1 ps-2')}>
                    {/* The tool it works with hangs past its face: it stands back a little so that the tool never covers the line. */}
                    <span className={cn('relative flex shrink-0 origin-left rtl:origin-right items-center justify-center transition-transform duration-(--motion-base) ease-standard', live && !avatar && !whiteLabel && 'scale-[0.86]')} style={{ width: avatarSize, height: avatarSize }}>
                        {avatar ? avatar(avatarSize) : <CoworkerFace agentId={agent.id} size={whiteLabel ? avatarSize : faceSize} alive={!whiteLabel} act={paused ? 'asleep' : (live?.act ?? ACT_OF[state])} />}
                    </span>
                    <span className={cn('min-w-0 flex-1', large && 'space-y-1')}>
                        <span className="flex items-baseline gap-2">
                            <span className={cn('min-w-0 flex-1 truncate', large ? 'text-[17px] leading-[22px]' : 'text-[15px] leading-5', bold ? 'font-semibold' : 'font-medium')}>{agent.name}</span>
                            {preview && <span className={cn('shrink-0 tabular-nums group-hover:invisible group-focus-within:invisible', large ? 'text-[15px] text-muted-foreground/60' : 'text-[11px] text-muted-foreground [@media(hover:none)]:invisible', bold && 'font-medium text-foreground')}>{shortRelativeTime(preview.updatedAt, locale)}</span>}
                        </span>
                        <span className={cn('flex items-center', large ? 'gap-2' : 'mt-0.5 gap-1.5')}>
                            <CoworkerStateChip state={state} count={unseenCount} locale={locale} large={large} />
                            <span className={cn('relative flex min-w-0 flex-1', large ? 'text-[15px] leading-5' : 'text-[13px] leading-[18px]')}>
                                <AnimatePresence initial={false} mode="popLayout">
                                    {live ? (
                                        <motion.span key="live" {...MOTION.fade} className="relative flex min-w-0 flex-1">
                                            <CoworkerActivity agentId={agent.id} label={live.label} />
                                        </motion.span>
                                    ) : (
                                        <motion.span key="line" {...MOTION.fade} className="min-w-0 flex-1 truncate text-muted-foreground">
                                            {lineText || '\u00a0'}
                                        </motion.span>
                                    )}
                                </AnimatePresence>
                            </span>
                        </span>
                    </span>
                </button>
                <TileMoreMenu agent={agent} actions={actions} large={large} onOpenChange={setMenuOpen} />
            </div>
        </TileMenu>
    )
    // The phone's list has no pointer to hover with, and with nothing waiting the glance would only repeat the line.
    if (!glance || large || glance.items.length === 0) return tile
    return (
        <CoworkerGlanceHover side="right" suppressed={menuOpen} {...glance} onOpenChat={onOpen}>
            <div>{tile}</div>
        </CoworkerGlanceHover>
    )
}

function TileMenu({ agent, actions, onOpenChange, children }: { agent: IsoAgent; actions: CoworkerMenuActions; onOpenChange?: (open: boolean) => void; children: ReactNode }) {
    return (
        <ContextMenu onOpenChange={onOpenChange}>
            <ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
            <ContextMenuContent>
                <CoworkerMenuItems agent={agent} actions={actions} kit={CONTEXT_KIT} />
            </ContextMenuContent>
        </ContextMenu>
    )
}

// Where the time sits, on hover or focus: the same actions as a right click, for a mouse that does not
// know about it and for a touch screen, where it is always there.
function TileMoreMenu({ agent, actions, large, onOpenChange }: { agent: IsoAgent; actions: CoworkerMenuActions; large: boolean; onOpenChange?: (open: boolean) => void }) {
    const t = useTranslations('workspaceView.tile')
    return (
        <DropdownMenu onOpenChange={onOpenChange}>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={t('more', { name: agent.name })}
                    className={cn('absolute opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-100', large ? 'top-1/2 end-3 size-8 -translate-y-1/2' : 'top-2 end-1.5 size-6')}
                >
                    <EllipsisIcon className="size-3.5" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="right" className="w-auto">
                <CoworkerMenuItems agent={agent} actions={actions} kit={DROPDOWN_KIT} />
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
