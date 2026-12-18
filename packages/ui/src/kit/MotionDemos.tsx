'use client'

import { motion } from 'motion/react'
import { useState, type ReactNode } from 'react'

import { cn } from '../cn'
import { RefreshCw } from '../icons'
import { AnimatedList, AnimatedListItem, Appear, cssBezier, Marquee, type MotionPresetName } from '../motion'
import { Button } from '../primitives/button'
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
    return (
        <DemoFrame
            toolbar={
                <>
                    <Button size="xs" variant="outline" onClick={() => setShown(value => !value)}>
                        {shown ? 'Out' : 'In'}
                    </Button>
                    <span className="font-mono text-[11px] text-foreground/40">MOTION.{preset}</span>
                </>
            }
        >
            <div className="flex h-24 items-center">
                <Appear preset={preset} show={shown} initial={false}>
                    <SampleCard />
                </Appear>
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
