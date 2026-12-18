import type { TargetAndTransition, Transition } from 'motion/react'

import { DISTANCE, TRANSITION } from './tokens'

export type MotionPreset = {
    initial: TargetAndTransition
    animate: TargetAndTransition
    exit: TargetAndTransition
    transition: Transition
}

// Spread on a motion element: `<motion.div {...MOTION.rise} />`. An exit is quicker than its
// entrance: what leaves should not hold the eye.
export const MOTION = {
    fade: {
        initial: { opacity: 0 },
        animate: { opacity: 1 },
        exit: { opacity: 0, transition: TRANSITION.fast },
        transition: TRANSITION.base,
    },
    rise: {
        initial: { opacity: 0, y: DISTANCE.rise },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, transition: TRANSITION.fast },
        transition: TRANSITION.base,
    },
    lift: {
        initial: { opacity: 0, y: DISTANCE.slide },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: DISTANCE.slide, transition: TRANSITION.fast },
        transition: TRANSITION.slow,
    },
    drop: {
        initial: { opacity: 0, y: -DISTANCE.rise },
        animate: { opacity: 1, y: 0 },
        exit: { opacity: 0, y: -DISTANCE.rise, transition: TRANSITION.fast },
        transition: TRANSITION.base,
    },
    pop: {
        initial: { opacity: 0, scale: DISTANCE.pop },
        animate: { opacity: 1, scale: 1 },
        exit: { opacity: 0, scale: DISTANCE.pop, transition: TRANSITION.micro },
        transition: TRANSITION.fast,
    },
    collapse: {
        initial: { opacity: 0, height: 0 },
        animate: { opacity: 1, height: 'auto' },
        exit: { opacity: 0, height: 0, transition: TRANSITION.base },
        transition: TRANSITION.slow,
    },
    // A column beside another takes its room as it comes and gives it back as it goes, so its
    // neighbour follows its edge. It is cut by its own edge rather than faded.
    widen: {
        initial: { width: 0 },
        animate: { width: 'auto' },
        exit: { width: 0, transition: TRANSITION.base },
        transition: TRANSITION.base,
    },
} as const satisfies Record<string, MotionPreset>

export type MotionPresetName = keyof typeof MOTION

export const MOTION_PRESET_NAMES = Object.keys(MOTION) as MotionPresetName[]
