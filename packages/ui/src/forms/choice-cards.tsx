'use client'

import { motion } from 'motion/react'
import { useId, type ReactNode } from 'react'

import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'
import { SPRING } from '../motion/tokens'

// `visual` is a flag, a logo or a band drawn above the option's text.
export type ChoiceCardOption<Value extends string> = { value: Value; label: string; summary?: string; visual?: ReactNode }

// Once one is picked, the others step back, and come forward again under the pointer.
export const PICKED_STANDS_OUT = 'transition-[opacity,filter,box-shadow,background-color] duration-(--motion-fast) ease-standard aria-[checked=false]:opacity-45 aria-[checked=false]:grayscale aria-[checked=false]:hover:opacity-100 aria-[checked=false]:hover:grayscale-0 aria-[checked=false]:focus-visible:opacity-100 aria-[checked=false]:focus-visible:grayscale-0'

// One of a few options, each a card with a title and a line under it: side by side from `sm`,
// stacked under it. The chosen one carries the beam, which slides to the next one chosen.
export function ChoiceCards<Value extends string>({
    label,
    options,
    value,
    onChange,
    disabled = false,
    pickedStandsOut = false,
    className,
}: {
    label: string
    options: readonly ChoiceCardOption<Value>[]
    value: Value
    onChange: (value: Value) => void
    disabled?: boolean
    pickedStandsOut?: boolean
    className?: string
}) {
    const beamId = useId()
    return (
        <div role="radiogroup" aria-label={label} className={cn('grid gap-2 sm:auto-cols-fr sm:grid-flow-col', className)}>
            {options.map(option => {
                const selected = value === option.value
                return (
                    <button
                        key={option.value}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={disabled}
                        onClick={() => onChange(option.value)}
                        className={cn('relative flex flex-col justify-start rounded-lg px-3 py-2.5 text-start ring-1 ring-border transition-colors duration-(--motion-fast) ease-standard disabled:opacity-50', !selected && 'enabled:hover:ring-foreground/20', pickedStandsOut && PICKED_STANDS_OUT)}
                    >
                        {selected && (
                            <motion.span layoutId={beamId} transition={SPRING.snappy} aria-hidden className="pointer-events-none absolute inset-0 rounded-[inherit]">
                                <BorderBeam animated pattern="arcs" tone="white" glow width={1} duration={7} />
                            </motion.span>
                        )}
                        {option.visual}
                        <span className="block min-w-0">
                            <span className="block text-sm font-medium">{option.label}</span>
                            {option.summary && <span className="block text-xs text-muted-foreground">{option.summary}</span>}
                        </span>
                    </button>
                )
            })}
        </div>
    )
}
