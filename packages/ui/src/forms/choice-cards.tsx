'use client'

import { BorderBeam } from '../BorderBeam'
import { cn } from '../cn'

export type ChoiceCardOption<Value extends string> = { value: Value; label: string; summary?: string }

// One of a few options, each a card with a title and a line under it: side by side from `sm`,
// stacked under it. The chosen one carries a plain white (dark) or black (light) beam.
export function ChoiceCards<Value extends string>({ label, options, value, onChange, disabled = false, className }: { label: string; options: readonly ChoiceCardOption<Value>[]; value: Value; onChange: (value: Value) => void; disabled?: boolean; className?: string }) {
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
                        className={cn('relative flex flex-col justify-start rounded-lg px-3 py-2.5 text-start ring-1 ring-border transition-colors disabled:opacity-50', !selected && 'enabled:hover:ring-foreground/20')}
                    >
                        {selected && <BorderBeam animated pattern="arcs" tone="white" glow width={1} duration={7} />}
                        <span className="block text-sm font-medium">{option.label}</span>
                        {option.summary && <span className="block text-xs text-muted-foreground">{option.summary}</span>}
                    </button>
                )
            })}
        </div>
    )
}
