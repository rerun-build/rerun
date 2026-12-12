'use client'

import { TextShimmer } from '@rerun/ui'
import { brandIconFilter } from '@rerun/ui/brand-icon'
import { useId, useState, type ReactNode } from 'react'

import type { ToolIconProps } from '@/hooks/useToolDisplay'
import { ChevronRightIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

export type StepStatus = 'done' | 'error' | 'running'

export function StepGlyph({ iconProps, className }: { iconProps: ToolIconProps; className?: string }) {
    const Svg = iconProps.icon
    if (!Svg) {
        return <img src={iconProps.src} alt="" className={cn('size-3.5 shrink-0 object-contain', className)} style={{ filter: brandIconFilter(iconProps.src) }} />
    }
    return <Svg className={cn('size-3.5 shrink-0', className)} />
}

type StepRowProps = {
    iconProps: ToolIconProps
    label: string
    detail?: ReactNode
    status: StepStatus
    elapsed?: ReactNode
    /** Takes the place of the glyph, with its own click (`pointer-events-auto`): the picture the step looked at. */
    thumb?: ReactNode
    children?: ReactNode
}

// The line's button lies under its text, so the picture at its start takes its own click without nesting a button.
/** One step of an agent's work on a single 28px line, which opens on what went in and what came out. */
export function StepRow({ iconProps, label, detail, status, elapsed, thumb, children }: StepRowProps) {
    const [open, setOpen] = useState(false)
    const textId = useId()
    const expandable = !!children
    return (
        <div>
            <div className="group/step relative flex h-7 items-center px-1.5 text-xs">
                <button
                    type="button"
                    disabled={!expandable}
                    onClick={() => setOpen(!open)}
                    aria-expanded={expandable ? open : undefined}
                    aria-labelledby={`${textId}-label ${textId}-detail`}
                    className="absolute inset-0 rounded-md transition-colors enabled:hover:bg-muted/60"
                />
                <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-2">
                    {thumb ?? <StepGlyph iconProps={iconProps} className="text-muted-foreground" />}
                    <span id={`${textId}-label`} className={cn('max-w-[60%] shrink-0 truncate font-medium', status === 'error' && 'text-destructive')}>{status === 'running' ? <TextShimmer className="text-xs">{label}</TextShimmer> : label}</span>
                    <span id={`${textId}-detail`} className="min-w-0 flex-1 truncate text-muted-foreground">{detail}</span>
                    {elapsed}
                    {expandable && <ChevronRightIcon className={cn('size-3 shrink-0 text-muted-foreground opacity-0 transition group-hover/step:opacity-100', open && 'rotate-90 rtl:-rotate-90 opacity-100')} />}
                </span>
            </div>
            {open && expandable && <div className="mx-1.5 mb-1 space-y-1.5">{children}</div>}
        </div>
    )
}
