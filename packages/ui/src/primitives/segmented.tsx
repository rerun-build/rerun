'use client'

import { motion } from 'motion/react'
import { useId, type KeyboardEvent, type ReactNode } from 'react'

import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import type { LucideIcon } from '../icons'
import { usePrefersReducedMotion } from '../motion/use-prefers-reduced-motion'
import { readingSign } from './reading-direction'
import { TooltipLabeled } from './tooltip'

export type SegmentedOption<T extends string> = { value: T; label: string; icon?: LucideIcon; content?: ReactNode }

// `field` fills a form row, `compact` sits inline next to a label or a figure, `floating` is the
// pill of a toolbar laid over a canvas. With an icon an option shows only the icon, its label
// becoming its accessible name and its tooltip (its title on `floating`).
export type SegmentedVariant = 'field' | 'compact' | 'floating'

const OUTLINED_TRACK = 'gap-0.5 rounded-lg border border-border bg-background p-0.5'

const TRACK: Record<SegmentedVariant, string> = {
    field: cn('flex w-full', OUTLINED_TRACK),
    compact: cn('inline-flex w-fit shrink-0', OUTLINED_TRACK),
    floating: 'relative inline-flex flex-wrap items-center justify-center gap-0.5 rounded-full border border-border bg-card/80 p-0.5 shadow-2xl backdrop-blur-md',
}

const OUTLINED_OPTION = { active: 'text-foreground', idle: 'text-muted-foreground hover:text-foreground', iconSize: 'size-3.5' }

const OPTION: Record<SegmentedVariant, { base: string; active: string; idle: string; icon: string; iconSize: string; content: string }> = {
    field: {
        base: 'relative flex min-h-7 flex-1 items-center justify-center rounded-md px-2 py-1 text-center text-xs leading-tight font-medium text-balance transition-colors',
        icon: 'px-0',
        content: 'gap-1.5',
        ...OUTLINED_OPTION,
    },
    compact: {
        base: 'relative flex h-6 min-w-12 items-center justify-center rounded-md px-2.5 text-[11px] font-medium whitespace-nowrap transition-colors',
        icon: 'min-w-7 px-0',
        content: 'gap-1',
        ...OUTLINED_OPTION,
    },
    floating: {
        base: 'relative inline-flex items-center justify-center rounded-full px-3 py-1 text-xs font-medium transition-colors',
        active: 'bg-accent text-accent-foreground',
        idle: 'text-muted-foreground hover:text-foreground',
        icon: 'size-7 p-0',
        iconSize: 'size-4',
        content: '',
    },
}

const PILL_SPRING = { type: 'spring', bounce: 0.15, duration: 0.35 } as const

export function Segmented<T extends string>({
    options,
    value,
    onChange,
    variant = 'field',
    label,
    disabled,
    className,
}: {
    options: SegmentedOption<T>[]
    value: T | null
    onChange: (value: T) => void
    variant?: SegmentedVariant
    label?: string
    disabled?: boolean
    className?: string
}) {
    const styles = OPTION[variant]
    const pillId = useId()
    const reduceMotion = usePrefersReducedMotion()
    const floating = variant === 'floating'
    const focusableIndex = Math.max(0, options.findIndex(option => option.value === value))

    function moveWithArrows(event: KeyboardEvent<HTMLDivElement>) {
        if (disabled || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
        const radios = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
        const from = radios.indexOf(event.target as HTMLButtonElement)
        if (from === -1) return
        event.preventDefault()
        const step = (event.key === 'ArrowRight' ? 1 : -1) * readingSign(event.currentTarget)
        const to = (from + step + options.length) % options.length
        onChange(options[to].value)
        radios[to]?.focus()
    }

    return (
        <div role="radiogroup" aria-label={label} data-slot="segmented" onKeyDown={moveWithArrows} className={cn(TRACK[variant], className)}>
            {floating && <BorderBeam pattern="arcs" tone="white" animated={false} glow angle={53} className="opacity-30" />}
            {options.map((option, index) => {
                const active = value === option.value
                const OptionIcon = option.icon
                const body = OptionIcon ? <OptionIcon className={styles.iconSize} /> : (option.content ?? option.label)
                const button = (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        aria-label={OptionIcon ? option.label : undefined}
                        title={OptionIcon && floating ? option.label : undefined}
                        tabIndex={index === focusableIndex ? 0 : -1}
                        data-value={option.value}
                        data-state={active ? 'active' : 'inactive'}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            styles.base,
                            active ? styles.active : styles.idle,
                            OptionIcon && styles.icon,
                            'outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50'
                        )}
                    >
                        {floating ? (
                            <>
                                {active && <BorderBeam animated pattern="arcs" tone="white" glow duration={11} />}
                                {body}
                            </>
                        ) : (
                            <>
                                {active && <motion.span layoutId={reduceMotion ? undefined : pillId} transition={PILL_SPRING} aria-hidden className="absolute inset-0 rounded-[inherit] bg-muted" />}
                                <span className={cn('relative flex items-center justify-center', styles.content)}>{body}</span>
                            </>
                        )}
                    </button>
                )
                return OptionIcon && !floating ? (
                    <TooltipLabeled key={option.value} label={option.label}>
                        {button}
                    </TooltipLabeled>
                ) : (
                    button
                )
            })}
        </div>
    )
}
