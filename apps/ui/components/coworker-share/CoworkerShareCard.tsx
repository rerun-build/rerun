'use client'

import type { CoworkerShareFormat } from '@rerun/contracts'
import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'

import type { CoworkerShareCardId, CoworkerShareStats } from '@/lib/coworker-share/stats'
import { cn } from '@/lib/utils'

import { CardContent } from './CardContent'
import { UnitPx } from './parts'

const ASPECT: Record<CoworkerShareFormat, string> = { story: '9 / 16', square: '1 / 1' }
// A square lays the same pieces out with a smaller unit.
const UNIT_SHARE: Record<CoworkerShareFormat, number> = { story: 0.01, square: 0.0068 }
const UNIT: Record<CoworkerShareFormat, string> = { story: '1cqw', square: '0.68cqw' }

// The picture people post when they share a coworker: 1080 x 1920 for a story, 1080 x 1080 for a
// post. Numbers only, never a conversation nor a customer's name.
export function CoworkerShareCard({ card, stats, format = 'story', className, style }: { card: CoworkerShareCardId; stats: CoworkerShareStats; format?: CoworkerShareFormat; className?: string; style?: CSSProperties }) {
    const ref = useRef<HTMLDivElement>(null)
    const [width, setWidth] = useState(360)
    useLayoutEffect(() => {
        const node = ref.current
        if (!node) return
        const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
        observer.observe(node)
        return () => observer.disconnect()
    }, [])

    return (
        <div ref={ref} className={cn('@container relative isolate overflow-hidden', className)} style={{ aspectRatio: ASPECT[format], ...style }}>
            <UnitPx value={width * UNIT_SHARE[format]}>
                <div className="absolute inset-0" style={{ '--u': UNIT[format] } as CSSProperties}>
                    <CardContent card={card} stats={stats} format={format} />
                </div>
            </UnitPx>
        </div>
    )
}
