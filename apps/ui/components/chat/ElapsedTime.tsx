'use client'

import { formatElapsed, useElapsed } from '@/hooks/useElapsed'

/**
 * Isolated live timer: owns its own state + interval (via useElapsed), so the tick every second
 * re-renders ONLY this <span>, not the parent block, hence neither Streamdown nor the rendering of
 * tool args/outputs. Returns null until the timer has ever run (historical messages already
 * finished at mount).
 */
export function ElapsedTime({ active, className }: { active: boolean; className?: string }) {
    const seconds = useElapsed(active)
    if (seconds === undefined) return null
    return <span className={className}>{formatElapsed(seconds)}</span>
}
