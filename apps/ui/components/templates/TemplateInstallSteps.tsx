'use client'

import { Icon } from '@/components/ui/icon'
import type { TemplateStep } from '@/lib/templates/useTemplateCta'
import { Stripes } from '@rerun/ui/primitives'

// What will happen, in order, when the button does not do everything at once: pay a plan, pay the
// template, place the agents. The button label only names the next step, this list says the rest: it
// keeps a "Start free trial" from looking like a subscription unrelated to the template being viewed.
export function TemplateInstallSteps({ steps }: { steps: TemplateStep[] }) {
    if (steps.length < 2) return null

    return (
        // A column of compact rows on phone, two stacked cards from sm: this block lives in the sheet
        // footer, above the buy button, and three tall cards took more than half of the sheet, leaving
        // no sheet to read. The icon sits left of the text instead of above, which costs one line per
        // step.
        <ol className="mb-3 grid gap-2 sm:grid-cols-2">
            {steps.map(step => (
                <li
                    key={step.label}
                    className="relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 gap-y-0.5 overflow-hidden rounded-lg border border-border bg-card p-2.5 sm:flex sm:flex-col sm:items-start sm:gap-1.5 sm:p-3"
                >
                    <Stripes />
                    {/* `relative` otherwise the absolute stripes would paint over the text (Icon's
                        variant already has it). In the grid the icon spans the two text lines;
                        `row-span`/`col-start` are inert from `sm:flex`. */}
                    <Icon icon={step.icon} size="sm" className="row-span-2" />
                    <p className="relative text-sm font-medium leading-tight text-foreground">{step.label}</p>
                    <p className="relative col-start-2 text-xs leading-snug text-muted-foreground">{step.caption}</p>
                </li>
            ))}
        </ol>
    )
}
