'use client'

import { motion } from 'motion/react'
import { useId, type KeyboardEvent, type ReactNode } from 'react'

import { cn } from '../cn'
import type { LucideIcon } from '../icons'
import { TRANSITION, usePrefersReducedMotion } from '../motion'
import { Glide } from './glide'
import { readingSign } from './reading-direction'
import { TooltipLabeled } from './tooltip'

export type SegmentedOption<T extends string> = { value: T; label: string; icon?: LucideIcon; content?: ReactNode }

// `field` fills a form row, `compact` sits inline next to a label or a figure, `floating` is the
// pill of a toolbar laid over a canvas. With an icon an option shows only the icon, its label
// becoming its accessible name and its tooltip (its title on `floating`).
export type SegmentedVariant = 'field' | 'compact' | 'floating'

// A recessed track, the choice a raised piece laid in it.
const TRACK: Record<SegmentedVariant, string> = {
    field: 'relative flex w-full gap-[5px] rounded-[10px] bg-foreground/[0.06] p-[3px]',
    compact: 'relative inline-flex w-fit shrink-0 gap-[5px] rounded-[9px] bg-foreground/[0.06] p-[3px]',
    floating: 'relative inline-flex flex-wrap items-center justify-center gap-[5px] rounded-[13px] bg-muted/85 p-1 shadow-2xl ring-1 ring-foreground/[0.06] backdrop-blur-md',
}

const COLOR = 'transition-colors ease-standard duration-(--motion-fast)'

const OPTION: Record<SegmentedVariant, { base: string; icon: string; iconSize: string; content: string }> = {
    field: { base: `relative flex min-h-7 flex-1 items-center justify-center rounded-[7px] px-2 py-1 text-center text-xs leading-tight font-medium text-balance ${COLOR}`, icon: 'px-0', iconSize: 'size-3.5', content: 'gap-1.5' },
    compact: { base: `relative flex h-6 min-w-12 items-center justify-center rounded-[6px] px-2.5 text-xs font-medium whitespace-nowrap ${COLOR}`, icon: 'min-w-8 px-0', iconSize: 'size-3.5', content: 'gap-1' },
    floating: { base: `relative inline-flex h-7 items-center justify-center rounded-[9px] px-3 text-xs font-medium ${COLOR}`, icon: 'w-8 px-0', iconSize: 'size-4', content: 'gap-1.5' },
}

const PILL = 'bg-white shadow-[0_0_0_0.5px_oklch(0_0_0/0.08),0_1px_2px_oklch(0_0_0/0.1),0_2px_6px_-1px_oklch(0_0_0/0.08)] dark:bg-white/[0.15] dark:shadow-[inset_0_1px_0_oklch(1_0_0/0.12),0_1px_3px_oklch(0_0_0/0.4)]'
// In pixels, not as a class: motion keeps a radius round only when it reads it from the style.
const PILL_RADIUS: Record<SegmentedVariant, number> = { field: 7, compact: 6, floating: 9 }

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
            <Glide className="bg-foreground/[0.06]" />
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
                        data-glide-row={!active && !disabled ? '' : undefined}
                        data-state={active ? 'active' : 'inactive'}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                        className={cn(
                            styles.base,
                            active ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                            OptionIcon && styles.icon,
                            'outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50'
                        )}
                    >
                        {active && <motion.span layoutId={reduceMotion ? undefined : pillId} transition={TRANSITION.base} aria-hidden className={cn('absolute inset-0', PILL)} style={{ borderRadius: PILL_RADIUS[variant] }} />}
                        <span className={cn('relative flex items-center justify-center', styles.content)}>{body}</span>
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
