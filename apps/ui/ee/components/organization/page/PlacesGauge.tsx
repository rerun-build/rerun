import { FILL } from '@rerun/ui/motion'
import { Progress } from '@rerun/ui/primitives'
import { motion } from 'motion/react'

import { cn } from '@/lib/utils'

const MAX_SEGMENTS = 10
const NEARLY_FULL = 0.9

// The workspaces of the plan, one segment each while they can be counted at a glance.
export function PlacesGauge({ taken, max, trial, label }: { taken: number; max: number; trial: boolean; label: string }) {
    if (max > MAX_SEGMENTS) return <Progress value={(taken / max) * 100} size="sm" tone={taken / max >= NEARLY_FULL ? 'warning' : 'brand'} label={label} />
    return (
        <span aria-hidden className="flex gap-1">
            {Array.from({ length: max }, (_, index) => (
                <span key={index} className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/10">
                    <motion.span {...FILL} animate={{ width: index < taken ? '100%' : '0%' }} className={cn('block h-full rounded-full', trial ? 'bg-brand' : 'bg-success')} />
                </span>
            ))}
        </span>
    )
}
