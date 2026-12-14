'use client'

import { hashUnit } from '@rerun/ui/iso-grid/iso'
import { usePrefersReducedMotion } from '@rerun/ui/motion'

type Flake = { left: number; size: number; fall: number; sway: number; swayFor: number; delay: number; opacity: number }

// Fine flakes over the whole screen.
const FLAKES = 46
const SIZE: [number, number] = [2, 5]
const FALL_SECONDS: [number, number] = [14, 26]
const SWAY: [number, number] = [8, 28]
const OPACITY: [number, number] = [0.45, 1]

const between = ([low, high]: [number, number], unit: number) => low + (high - low) * unit

// The same flakes on every render, so a re-render never reshuffles the sky.
const FLAKE_LIST: Flake[] = Array.from({ length: FLAKES }, (_, i) => {
    const key = `flurry-${i}`
    const fall = between(FALL_SECONDS, hashUnit(key, 2))
    return {
        left: hashUnit(key, 1) * 100,
        size: between(SIZE, hashUnit(key, 3)),
        fall,
        sway: between(SWAY, hashUnit(key, 4)),
        swayFor: 3 + hashUnit(key, 5) * 4,
        delay: -hashUnit(key, 6) * fall,
        opacity: between(OPACITY, hashUnit(key, 7)),
    }
})

// Snow falling behind nothing and in front of everything, without catching a click. Gone for whoever
// asked their system to reduce motion. Each flake is its own layer, so the compositor moves them
// without the page laying out or painting again (RER-499).
export function Snowfall() {
    const reducedMotion = usePrefersReducedMotion()
    if (reducedMotion) return null

    return (
        <div aria-hidden className="snowfall pointer-events-none fixed inset-0 z-40 overflow-hidden [contain:strict]">
            {FLAKE_LIST.map((flake, i) => (
                <span
                    key={i}
                    className="absolute inset-y-0 block will-change-transform"
                    style={{ left: `${flake.left}%`, width: flake.size, animation: `snow-fall ${flake.fall}s linear ${flake.delay}s infinite` }}
                >
                    <span
                        className="block will-change-transform"
                        style={{ fontSize: flake.sway, animation: `snow-sway ${flake.swayFor}s ease-in-out ${flake.delay}s infinite alternate` }}
                    >
                        <span className="block rounded-full" style={{ width: flake.size, height: flake.size, opacity: flake.opacity, background: 'var(--snow-flake)' }} />
                    </span>
                </span>
            ))}
        </div>
    )
}

