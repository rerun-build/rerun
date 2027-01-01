'use client'

import { AnimatePresence, motion } from 'motion/react'
import { useState, type ComponentType, type ReactNode } from 'react'

import { cn } from '../cn'
import { Bell, Pencil, RefreshCw, Server, Share2, Wrench } from '../icons'
import { useUiDirection } from '../locale'
import { AnimatedList, AnimatedListItem, Appear, cssBezier, FILL, HOP, ICON_MOVE, ICON_POSES, ICON_REST, LAND, Marquee, RING, ScrambleText, SLIDE, type IconPose, type MotionPresetName } from '../motion'
import { Button } from '../primitives/button'
import { Glide } from '../primitives/glide'
import { AnimatedSize, StepTransition, useStepDirection } from '../steps'

function SampleCard({ className }: { className?: string }) {
    return (
        <div className={cn('flex w-48 flex-col gap-2 rounded-lg bg-popover p-3 shadow-md ring-1 ring-foreground/10', className)}>
            <span className="h-2 w-20 rounded-full bg-foreground/70" />
            <span className="h-2 w-32 rounded-full bg-foreground/20" />
            <span className="h-2 w-24 rounded-full bg-foreground/20" />
        </div>
    )
}

function DemoFrame({ toolbar, className, children }: { toolbar: ReactNode; className?: string; children: ReactNode }) {
    return (
        <div className="flex flex-col gap-2">
            <div className={cn('relative flex min-h-40 items-center justify-center overflow-hidden rounded-xl border border-border bg-card p-6', className)}>{children}</div>
            <div className="flex flex-wrap items-center gap-1.5">{toolbar}</div>
        </div>
    )
}

export function PresetDemo({ preset }: { preset: MotionPresetName }) {
    const [shown, setShown] = useState(true)
    const fromBottomEdge = preset === 'sheet'
    return (
        <DemoFrame
            className={fromBottomEdge ? 'items-end pb-0' : undefined}
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setShown(value => !value)}>
                        {shown ? 'Out' : 'In'}
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">MOTION.{preset}</span>
                </>
            }
        >
            <div className={cn('flex h-24', fromBottomEdge ? 'items-end' : 'items-center')}>
                <Appear preset={preset} show={shown} initial={false}>
                    <SampleCard className={fromBottomEdge ? 'rounded-b-none' : undefined} />
                </Appear>
            </div>
        </DemoFrame>
    )
}

const SLIDE_TABS = ['Chat', 'Files', 'Runs']

export function SlideDemo() {
    const [tab, setTab] = useState(0)
    const travel = useStepDirection(tab)
    const direction = useUiDirection() === 'rtl' ? -travel : travel
    return (
        <DemoFrame
            className="flex-col items-stretch justify-start gap-3"
            toolbar={<span className="font-mono text-[11px] text-foreground/40">SLIDE · custom={'{direction}'}</span>}
        >
            <div className="flex gap-1 self-center rounded-lg bg-foreground/5 p-1">
                {SLIDE_TABS.map((name, index) => (
                    <button
                        key={name}
                        type="button"
                        onClick={() => setTab(index)}
                        className={cn('rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-(--motion-fast) ease-standard', index === tab ? 'bg-popover text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground')}
                    >
                        {name}
                    </button>
                ))}
            </div>
            <div className="relative flex justify-center overflow-hidden">
                <AnimatePresence mode="popLayout" custom={direction} initial={false}>
                    <motion.div key={tab} custom={direction} {...SLIDE}>
                        <div className="flex w-48 flex-col gap-2 rounded-lg bg-popover p-3 ring-1 ring-foreground/10">
                            <span className="text-sm font-medium text-foreground">{SLIDE_TABS[tab]}</span>
                            <span className="h-2 w-32 rounded-full bg-foreground/20" />
                        </div>
                    </motion.div>
                </AnimatePresence>
            </div>
        </DemoFrame>
    )
}

const GLIDE_ROWS = ['Profile', 'Members', 'Billing', 'Usage']

export function GlideDemo() {
    return (
        <DemoFrame toolbar={<span className="font-mono text-[11px] text-foreground/40">Glide</span>}>
            <div className="relative flex w-48 flex-col rounded-lg bg-popover p-1 ring-1 ring-foreground/10">
                <Glide />
                {GLIDE_ROWS.map(name => (
                    <button key={name} type="button" data-glide-row="" className="relative rounded-md px-2.5 py-1.5 text-start text-sm text-foreground outline-none">
                        {name}
                    </button>
                ))}
            </div>
        </DemoFrame>
    )
}

const POSED_ICONS: { pose: IconPose; Icon: ComponentType<{ className?: string }> }[] = [
    { pose: 'tilt', Icon: Bell },
    { pose: 'lean', Icon: Pencil },
    { pose: 'turn', Icon: Wrench },
    { pose: 'rewind', Icon: RefreshCw },
    { pose: 'lift', Icon: Server },
    { pose: 'nudge', Icon: Share2 },
]

export function IconPoseDemo() {
    const [lit, setLit] = useState<IconPose | null>(null)
    return (
        <DemoFrame toolbar={<span className="font-mono text-[11px] text-foreground/40">ICON_POSES · ICON_REST · ICON_MOVE</span>}>
            <div className="grid w-full max-w-64 grid-cols-2 gap-1 rounded-lg bg-popover p-1 ring-1 ring-foreground/10" onPointerLeave={() => setLit(null)}>
                {POSED_ICONS.map(({ pose, Icon }) => (
                    <button
                        key={pose}
                        type="button"
                        onPointerEnter={() => setLit(pose)}
                        onFocus={() => setLit(pose)}
                        onBlur={() => setLit(null)}
                        className={cn('flex items-center gap-2 rounded-md px-2 py-1.5 text-start font-mono text-xs text-foreground outline-none transition-colors duration-(--motion-fast) ease-standard', lit === pose && 'bg-foreground/[0.07]')}
                    >
                        <motion.span className="inline-flex" animate={lit === pose ? ICON_POSES[pose] : ICON_REST} transition={ICON_MOVE}>
                            <Icon className="size-4" />
                        </motion.span>
                        {pose}
                    </button>
                ))}
            </div>
        </DemoFrame>
    )
}

// A face standing on a pill of its name: it hops off under the pointer (or a press, on a touch
// screen) and lands back when it leaves.
export function HopDemo() {
    const [up, setUp] = useState(false)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setUp(value => !value)}>
                        {up ? 'Land' : 'Hop'}
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">HOP · LAND</span>
                </>
            }
        >
            <button type="button" onPointerEnter={() => setUp(true)} onPointerLeave={() => setUp(false)} onFocus={() => setUp(true)} onBlur={() => setUp(false)} className="relative mt-8 flex h-7 items-center rounded-full bg-foreground/[0.07] px-3 pt-1 text-xs font-semibold text-foreground outline-none">
                <motion.span initial={false} animate={up ? HOP : LAND} className="absolute -top-8 start-1/2 -ms-5 flex size-10 items-center justify-center gap-1.5 rounded-full bg-brand">
                    <span className="size-1.5 rounded-full bg-background" />
                    <span className="size-1.5 rounded-full bg-background" />
                </motion.span>
                Nova
            </button>
        </DemoFrame>
    )
}

export function OrbitDemo() {
    return (
        <DemoFrame toolbar={<span className="font-mono text-[11px] text-foreground/40">.motion-orbit · --motion-orbit-angle</span>}>
            <span className="motion-orbit relative flex h-11 items-center rounded-full p-0.5" style={{ background: 'conic-gradient(from var(--motion-orbit-angle), var(--brand) 0deg 200deg, var(--background) 270deg, var(--brand) 330deg)' }}>
                <span className="flex h-full items-center rounded-full bg-brand px-5 text-sm font-semibold text-white">Start</span>
            </span>
        </DemoFrame>
    )
}

export function FamilyHopDemo() {
    const [run, setRun] = useState(0)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setRun(value => value + 1)}>
                        Hop
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">.motion-hop</span>
                </>
            }
        >
            <div className="flex items-end gap-3">
                {[0, 0.14].map(delay => (
                    <span key={`${run}-${delay}`} className={cn('size-10 rounded-xl bg-brand', run > 0 && 'motion-hop')} style={{ animationDelay: `${delay}s` }} />
                ))}
            </div>
        </DemoFrame>
    )
}

const LIST_SEED = ['Inbox triage', 'Weekly report', 'Lead follow-up']
const LIST_MORE = ['Invoice reminder', 'Release notes', 'Churn watch', 'Meeting prep', 'Support digest']

export function ListDemo() {
    const [items, setItems] = useState(LIST_SEED)
    const [run, setRun] = useState(0)
    const add = () => setItems(current => [LIST_MORE.find(name => !current.includes(name)) ?? `Task ${current.length + 1}`, ...current])
    const remove = () => setItems(current => current.slice(1))
    const shuffle = () => setItems(current => [...current.slice(1), ...current.slice(0, 1)])

    return (
        <DemoFrame
            className="items-start"
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={add}>
                        Add
                    </Button>
                    <Button size="xs" variant="outline" onClick={remove} disabled={items.length === 0}>
                        Remove
                    </Button>
                    <Button size="xs" variant="outline" onClick={shuffle} disabled={items.length < 2}>
                        Reorder
                    </Button>
                    <Button size="icon-xs" variant="ghost" aria-label="Replay" onClick={() => setRun(value => value + 1)}>
                        <RefreshCw className="size-3" />
                    </Button>
                </>
            }
        >
            <AnimatedList key={run} as="ul" className="flex w-full max-w-64 flex-col gap-1.5">
                {items.map(name => (
                    <AnimatedListItem key={name} as="li" className="rounded-lg bg-popover px-3 py-2 text-sm text-foreground ring-1 ring-foreground/10">
                        {name}
                    </AnimatedListItem>
                ))}
            </AnimatedList>
        </DemoFrame>
    )
}

const STEPS = ['Pick a template', 'Connect the apps', 'Say hello']

export function StepDemo() {
    const [step, setStep] = useState(0)
    const direction = useStepDirection(step)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setStep(value => Math.max(0, value - 1))} disabled={step === 0}>
                        Back
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => setStep(value => Math.min(STEPS.length - 1, value + 1))} disabled={step === STEPS.length - 1}>
                        Next
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">StepTransition</span>
                </>
            }
        >
            <StepTransition stepKey={step} direction={direction}>
                <div className="flex w-56 flex-col gap-1 rounded-lg bg-popover p-3 ring-1 ring-foreground/10">
                    <span className="font-mono text-[11px] text-foreground/40">
                        {step + 1} / {STEPS.length}
                    </span>
                    <span className="text-sm font-medium text-foreground">{STEPS[step]}</span>
                </div>
            </StepTransition>
        </DemoFrame>
    )
}

export function SizeDemo() {
    const [long, setLong] = useState(false)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setLong(value => !value)}>
                        {long ? 'Shorter' : 'Longer'}
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">AnimatedSize</span>
                </>
            }
        >
            <AnimatedSize className="w-64 rounded-lg bg-popover ring-1 ring-foreground/10">
                <div className="flex flex-col gap-2 p-3">
                    <span className="h-2 w-24 rounded-full bg-foreground/70" />
                    {long && (
                        <>
                            <span className="h-2 w-48 rounded-full bg-foreground/20" />
                            <span className="h-2 w-40 rounded-full bg-foreground/20" />
                            <span className="h-2 w-44 rounded-full bg-foreground/20" />
                        </>
                    )}
                </div>
            </AnimatedSize>
        </DemoFrame>
    )
}

const FILL_VALUES = [66, 82, 94]

// The bar fills from empty each time it comes in, and glides between two values while it stays.
export function FillDemo() {
    const [step, setStep] = useState(0)
    const [mount, setMount] = useState(0)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setMount(value => value + 1)}>
                        Again
                    </Button>
                    <Button size="xs" variant="outline" onClick={() => setStep(value => (value + 1) % FILL_VALUES.length)}>
                        Next value
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">FILL</span>
                </>
            }
        >
            <span key={mount} className="block h-1.5 w-56 overflow-hidden rounded-full bg-muted-foreground/20">
                <motion.span {...FILL} animate={{ width: `${FILL_VALUES[step]}%` }} className="block h-full rounded-full bg-brand" />
            </span>
        </DemoFrame>
    )
}

export function RingDemo() {
    const [count, setCount] = useState(2)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setCount(value => value + 1)}>
                        New item
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">RING</span>
                </>
            }
        >
            <span className="relative flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-destructive/12 px-1.5 text-[11px] font-semibold text-destructive tabular-nums">
                <motion.span key={count} aria-hidden {...RING} className="pointer-events-none absolute inset-0 rounded-full border border-destructive" />
                {count}
            </span>
        </DemoFrame>
    )
}

// Two rows of the shelf, in two directions at two speeds: they never move together.
export function MarqueeDemo() {
    const chip = (index: number) => <span key={index} className="h-8 w-16 shrink-0 rounded-full bg-foreground/15" />
    return (
        <DemoFrame toolbar={<span className="font-mono text-[11px] text-foreground/40">Marquee</span>}>
            <div className="flex w-full flex-col gap-3">
                <Marquee>{Array.from({ length: 8 }, (_, index) => chip(index))}</Marquee>
                <Marquee reverse speed="slow">
                    {Array.from({ length: 8 }, (_, index) => chip(index))}
                </Marquee>
            </div>
        </DemoFrame>
    )
}

const SCRAMBLE_NAMES = ['New conversation', 'Bakeries in Lyon', 'Q4 report', 'اجتماع الفريق', '東京の売上レポート']

export function ScrambleDemo() {
    const [index, setIndex] = useState(0)
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setIndex(value => (value + 1) % SCRAMBLE_NAMES.length)}>
                        Rename
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">ScrambleText</span>
                </>
            }
        >
            <ScrambleText text={SCRAMBLE_NAMES[index]} className="max-w-56 truncate rounded-lg bg-popover px-3 py-2 text-sm font-medium text-foreground ring-1 ring-foreground/10" />
        </DemoFrame>
    )
}

export type EaseLane = { label: string; ease: readonly [number, number, number, number]; duration: number; uses?: number }

// Every lane runs the same distance at once: two curves that should be one read as two rhythms.
export function EaseRace({ lanes }: { lanes: EaseLane[] }) {
    const [run, setRun] = useState(0)
    return (
        <DemoFrame
            className="block p-4"
            toolbar={
                <Button size="xs" variant="outline" onClick={() => setRun(value => value + 1)}>
                    <RefreshCw className="size-3" />
                    Replay
                </Button>
            }
        >
            <div key={run} className="flex w-full flex-col gap-3">
                {lanes.map(lane => (
                    <div key={lane.label} className="flex flex-col gap-1">
                        <div className="flex flex-col gap-0.5 font-mono text-[11px] sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                            <span className="text-foreground/70">{lane.label}</span>
                            <span className="text-foreground/40">
                                {cssBezier(lane.ease)} · {Math.round(lane.duration * 1000)}ms{lane.uses ? ` · ${lane.uses}×` : ''}
                            </span>
                        </div>
                        <div className="relative h-3 rounded-full bg-foreground/5">
                            <motion.span
                                className="absolute top-0 size-3 rounded-full bg-foreground"
                                initial={{ left: '0%' }}
                                animate={{ left: 'calc(100% - 0.75rem)' }}
                                transition={{ duration: lane.duration, ease: [...lane.ease], delay: 0.2 }}
                            />
                        </div>
                    </div>
                ))}
            </div>
        </DemoFrame>
    )
}
