'use client'

import type { CrewMember, NotchIslandNotch } from '@rerun/contracts'
import { CountPip } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { useNow } from '@/hooks/useNow'
import { GripVerticalIcon } from '@/lib/icons'

import { AskField, CrewBuddy, CrewMemberRow, CrewStateDot, DoneCard, RequestCard, requestHeight, Swap, Wings } from './IslandParts'
import { NOTCH, type IslandAlert, type IslandPhase, type IslandProps, type IslandSize } from './island-model'
import { NotchShell } from './NotchShell'

// A pointer that only crosses the island on its way to the menu bar does not open it.
const OPEN_DELAY_MS = 90
const CLOSE_DELAY_MS = 220
const SHOWN_MAX = 3
// Room in the middle of the top row of an open bar without a notch, for its grip.
const GRIP_GAP = 36

type Drawn = { size: IslandSize; wings: { left: ReactNode; right: ReactNode }; body?: ReactNode }

type DrawContext = IslandProps & { phase: IslandPhase; now: number; gap: number; hasNotch: boolean; notch: NotchIslandNotch }

function waitingCount(crew: CrewMember[]) {
    return crew.filter(member => member.state === 'waiting').length
}

function workingCount(crew: CrewMember[]) {
    return crew.filter(member => member.state === 'working').length
}

function MiniBuddies({ crew }: { crew: CrewMember[] }) {
    return (
        <span className="mt-1 flex -space-x-1.5">
            <AnimatePresence initial={false}>
                {crew.slice(0, 3).map(member => (
                    <motion.span key={member.id} layout initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} className="rounded-full">
                        <CrewBuddy id={member.id} mood={member.state} size={22} />
                    </motion.span>
                ))}
            </AnimatePresence>
        </span>
    )
}

function alertSize(alert: IslandAlert, width: number, notch: NotchIslandNotch): IslandSize {
    if (alert.kind === 'done') return { width, height: notch.height + 56, radius: 26 }
    return { width, height: notch.height + requestHeight(alert.request), radius: 28 }
}

function alertBody(alert: IslandAlert, context: DrawContext) {
    return alert.kind === 'done' ? <DoneCard done={alert.done} onOpen={context.onOpenDone} /> : <RequestCard request={alert.request} onAnswer={context.onAnswer} onOpen={context.onOpenRequest} onDismiss={context.onDismiss} />
}

// At rest, the buddies at work on the left and what waits on the right; open, one line per coworker
// and the field that opens Quick ask.
function draw(context: DrawContext): Drawn {
    const { crew, phase, alert, now, gap, hasNotch, notch } = context
    const waiting = waitingCount(crew)
    const wings = {
        left: <MiniBuddies crew={crew} />,
        right: waiting > 0 ? <CountPip count={waiting} tone="attention" /> : workingCount(crew) > 0 && <CrewStateDot state="working" />,
    }
    if (phase === 'alert' && alert) return { size: alertSize(alert, 400, notch), wings, body: alertBody(alert, context) }
    if (phase === 'open') {
        const shown = crew.slice(0, SHOWN_MAX)
        return {
            size: { width: 460, height: notch.height + 16 + Math.max(shown.length, 1) * 46 + 52, radius: 32 },
            wings,
            body: (
                <div className="flex flex-col gap-1 px-2.5 pt-1 pb-3">
                    {shown.map(member => (
                        <CrewMemberRow key={member.id} member={member} now={now} onOpen={context.onOpenMember} />
                    ))}
                    <div className="mt-1 px-1">
                        <AskField shortcut={context.askShortcut} onAsk={context.onAsk} />
                    </div>
                </div>
            ),
        }
    }
    return { size: { width: gap + 92, height: hasNotch ? notch.height : 28, radius: hasNotch ? 12 : 14 }, wings }
}

// In the middle of the top row of an open bar without a notch: drag it along the top edge, double click to recentre.
function Grip({ height, onGrab, onRecentre }: { height: number; onGrab?: IslandProps['onGrab']; onRecentre?: IslandProps['onRecentre'] }) {
    const t = useTranslations('desktopShell.notchIsland')
    return (
        <button
            type="button"
            aria-label={t('move')}
            title={t('moveHint')}
            onPointerDown={onGrab}
            onDoubleClick={onRecentre}
            style={{ height }}
            className="absolute top-0 left-1/2 flex w-9 -translate-x-1/2 cursor-grab touch-none items-center justify-center text-muted-foreground/60 transition-colors duration-(--motion-fast) ease-standard hover:text-foreground active:cursor-grabbing"
        >
            <GripVerticalIcon className="size-3.5 rotate-90" />
        </button>
    )
}

function useHover() {
    const [hovered, setHovered] = useState(false)
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
    useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])
    const change = (next: boolean) => {
        if (timer.current) clearTimeout(timer.current)
        timer.current = setTimeout(() => setHovered(next), next ? OPEN_DELAY_MS : CLOSE_DELAY_MS)
    }
    return [hovered, change] as const
}

/** Rerun's island, fused to the notch of a MacBook: at rest, then open under the pointer, then open on its own for a request or a run that ended. */
export function NotchIsland(props: IslandProps) {
    const t = useTranslations('desktopShell.notchIsland')
    const now = useNow(30_000)
    const [hovered, setHovered] = useHover()
    const hasNotch = props.hasNotch ?? true
    const notch = props.notch ?? NOTCH
    // An alert that goes (answered, opened, folded away) under the pointer folds the island too, until
    // the hover has really ended: it does not open on the crew under the pointer that just let the alert
    // go, nor grow back under it while the hover's close delay runs out.
    const hasAlert = Boolean(props.alert)
    const [hadAlert, setHadAlert] = useState(hasAlert)
    const [folded, setFolded] = useState(false)
    if (hasAlert !== hadAlert) {
        setHadAlert(hasAlert)
        if (!hasAlert && hovered) setFolded(true)
    }
    if (folded && !hovered) setFolded(false)
    // A request or a run that ended holds the island open under the pointer that comes to answer it.
    const phase: IslandPhase = props.alert ? 'alert' : hovered && !folded ? 'open' : 'rest'
    const withGrip = phase === 'open' && !hasNotch && props.movable === true
    const context: DrawContext = { ...props, phase, now, hasNotch, notch, gap: hasNotch ? notch.width : withGrip ? GRIP_GAP : 8 }
    const drawn = draw(context)
    const bodyKey = phase === 'alert' && props.alert ? (props.alert.kind === 'done' ? props.alert.done.id : props.alert.request.id) : phase

    return (
        <NotchShell size={drawn.size} hasNotch={hasNotch} raised={phase !== 'rest'} label={t('label')} onHoverChange={setHovered}>
            {/* Laid out at its final width and centred on the notch: the spring uncovers it evenly on both sides. */}
            <div className="absolute inset-y-0 left-1/2 -translate-x-1/2" style={{ width: drawn.size.width }}>
                <Wings gap={context.gap} height={notch.height} left={drawn.wings.left} right={drawn.wings.right} />
                {withGrip && <Grip height={notch.height} onGrab={props.onGrab} onRecentre={props.onRecentre} />}
                {drawn.body && (
                    <div className="absolute inset-x-0 bottom-0" style={{ top: notch.height }}>
                        <Swap id={bodyKey}>{drawn.body}</Swap>
                    </div>
                )}
            </div>
        </NotchShell>
    )
}
