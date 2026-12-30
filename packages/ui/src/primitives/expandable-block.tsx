'use client'

import { useRef, useState, type ComponentProps, type ReactNode } from 'react'

import { cn } from '../cn'
import { ChevronDownIcon, ChevronUpIcon } from '../icons'
import { Badge } from './badge'
import { useElementSize } from './use-element-size'

type ExpandableBlockProps = {
    maxHeight: number
    // Until the first measure: held to `maxHeight`, or left at its own height.
    cappedUntilMeasured?: boolean
    badge: Pick<ComponentProps<typeof Badge>, 'tone' | 'glow' | 'className'>
    labels: { more: string; less: string }
    children: ReactNode
}

/** A block taller than its cap ends in a fade and opens on a centred pill. */
export function ExpandableBlock({ maxHeight, cappedUntilMeasured = false, badge, labels, children }: ExpandableBlockProps) {
    const contentRef = useRef<HTMLDivElement>(null)
    const { height: contentHeight } = useElementSize(contentRef)
    const [expanded, setExpanded] = useState(false)

    const overflows = contentHeight > maxHeight
    const collapsed = overflows && !expanded
    const restingHeight = cappedUntilMeasured ? maxHeight : undefined

    return (
        <div className="flex flex-col">
            <div
                className={cn('overflow-hidden transition-[max-height] ease-standard duration-(--motion-slow)', collapsed && '[mask-image:linear-gradient(to_bottom,black_calc(100%-3rem),transparent)]')}
                style={{ maxHeight: overflows ? (collapsed ? maxHeight : contentHeight) : restingHeight }}
            >
                <div ref={contentRef}>{children}</div>
            </div>
            {overflows && (
                <button type="button" aria-expanded={expanded} onClick={() => setExpanded(open => !open)} className="mt-2 self-center opacity-80 transition-opacity hover:opacity-100">
                    <Badge size="xs" {...badge} trailing={expanded ? <ChevronUpIcon className="size-3" /> : <ChevronDownIcon className="size-3" />}>
                        {expanded ? labels.less : labels.more}
                    </Badge>
                </button>
            )}
        </div>
    )
}
