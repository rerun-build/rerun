import type { Transition } from 'motion/react'

type Bezier = readonly [number, number, number, number]

// The house curve: a fast start that decelerates hard, so an element is there almost at once and
// then settles. Nothing in the product overshoots and comes back.
export const EASE = {
    standard: [0.22, 1, 0.36, 1],
    inOut: [0.42, 0, 0.58, 1],
    decelerate: [0, 0, 0.2, 1],
    // The bob of a coworker on the board, and its hop.
    bob: [0.3, 0, 0.3, 1],
} as const satisfies Record<string, Bezier>

// Seconds, the unit of motion. The same values exist in CSS as --motion-* (theme.css).
export const DURATION = {
    micro: 0.12,
    fast: 0.16,
    base: 0.22,
    slow: 0.3,
} as const

export const SPRING = {
    snappy: { type: 'spring', stiffness: 500, damping: 38 },
    soft: { type: 'spring', stiffness: 260, damping: 26 },
} as const satisfies Record<string, Transition>

export const TRANSITION = {
    micro: { duration: DURATION.micro, ease: EASE.standard },
    fast: { duration: DURATION.fast, ease: EASE.standard },
    base: { duration: DURATION.base, ease: EASE.standard },
    slow: { duration: DURATION.slow, ease: EASE.standard },
} as const satisfies Record<string, Transition>

// How far an element travels when it comes in: enough to read as arriving, never as flying.
export const DISTANCE = {
    rise: 6,
    slide: 20,
    pop: 0.96,
    fold: 0.98,
} as const

const STAGGER_STEP = 0.03
const STAGGER_MAX = 0.24

// A list comes in item after item, but a long one never makes the last row wait.
export function staggerDelay(index: number): number {
    return Math.min(index * STAGGER_STEP, STAGGER_MAX)
}

export function cssBezier(bezier: Bezier): string {
    return `cubic-bezier(${bezier.join(', ')})`
}
