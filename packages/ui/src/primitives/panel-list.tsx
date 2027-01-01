'use client'

import type { KeyboardEvent, ReactNode } from 'react'
import { cn } from '../cn'
import { PANEL_CARD, PanelLayoutContext } from './panel-row'
import { readingSign } from './reading-direction'

export function PanelScroller({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn('min-h-0 flex-1 overflow-y-auto p-3', className)}>{children}</div>
}

// One grey block: its `PanelRow`s and `PanelToggle`s are its lines, a hairline between two of them.
export function PanelList({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <PanelLayoutContext.Provider value="list">
            <div className={cn('overflow-hidden', PANEL_CARD, className)}>{children}</div>
        </PanelLayoutContext.Provider>
    )
}

const ARROW_STEP: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

// One choice among several, each a `PanelRow` with `checked`: the arrows move to the next choice and pick
// it, as a radio group does. `empty`: none is picked yet, so the group itself takes Tab until one is.
export function PanelRadioGroup({ label, empty = false, children, className }: { label: string; empty?: boolean; children: ReactNode; className?: string }) {
    const move = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = ARROW_STEP[event.key]
        if (!step || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
        const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]:not([aria-disabled="true"])')]
        const sideways = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
        const delta = step * (sideways ? readingSign(event.currentTarget) : 1)
        const onGroup = event.target === event.currentTarget
        const from = onGroup ? Math.min(-delta, 0) : radios.indexOf(event.target as HTMLElement)
        if (radios.length === 0 || (from === -1 && !onGroup)) return
        event.preventDefault()
        const next = radios[(from + delta + radios.length) % radios.length]
        next.focus()
        next.click()
    }
    return (
        <div role="radiogroup" aria-label={label} tabIndex={empty ? 0 : undefined} onKeyDown={move} className={cn('flex w-full', empty && 'rounded-xl focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none', className)}>
            <PanelList className="w-full">{children}</PanelList>
        </div>
    )
}

// Tiles, one column on a narrow surface and two once there is room.
export function PanelGrid({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <PanelLayoutContext.Provider value="grid">
            <div className="@container">
                <div className={cn('grid grid-cols-1 content-start gap-2 @sm:grid-cols-2', className)}>{children}</div>
            </div>
        </PanelLayoutContext.Provider>
    )
}

type PanelSectionProps = {
    label: ReactNode
    // The line that says what the section is for.
    description?: ReactNode
    // On the title's right: a count, a toggle, a button.
    aside?: ReactNode
    children?: ReactNode
    className?: string
}

// The one header of a group of settings or rows: a title, a short line under it, then the block.
export function PanelSection({ label, description, aside, children, className }: PanelSectionProps) {
    return (
        <section className={cn('flex flex-col gap-2.5', className)}>
            <header className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-medium text-foreground">{label}</h3>
                    {description && <p className="text-xs text-muted-foreground">{description}</p>}
                </div>
                {aside && <div className="flex shrink-0 items-center self-center">{aside}</div>}
            </header>
            {children && <div className="flex flex-col gap-2">{children}</div>}
        </section>
    )
}

// `countLabel` is the count already worded by the caller in the reader's language ("3 triggers");
// `count` + `noun` is the older English-only form.
type PanelListHeaderProps = { children?: ReactNode; className?: string } & ({ count: number; noun: string; countLabel?: never } | { countLabel: string; count?: never; noun?: never } | { count?: never; noun?: never; countLabel?: never })

export function PanelListHeader({ count, noun, countLabel, children, className }: PanelListHeaderProps) {
    return (
        <div className={cn('flex items-center justify-between gap-2 border-b border-border px-3 py-2', className)}>
            {countLabel !== undefined ? (
                <p className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{countLabel}</p>
            ) : (
                count !== undefined && (
                    <p className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                        {count} {noun}
                        {count !== 1 ? 's' : ''}
                    </p>
                )
            )}
            {children}
        </div>
    )
}
