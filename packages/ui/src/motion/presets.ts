import type { TargetAndTransition, Transition, Variants } from 'motion/react'

import { DISTANCE, DURATION, EASE, TRANSITION } from './tokens'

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
    // A menu grows out of its trigger: Radix sets the transform origin on its content.
    unfold: {
        initial: { opacity: 0, scale: DISTANCE.pop, y: -DISTANCE.rise },
        animate: { opacity: 1, scale: 1, y: 0 },
        exit: { opacity: 0, scale: DISTANCE.fold, transition: TRANSITION.micro },
        transition: TRANSITION.base,
    },
    unfoldSide: {
        initial: { opacity: 0, scale: DISTANCE.pop, x: -DISTANCE.rise },
        animate: { opacity: 1, scale: 1, x: 0 },
        exit: { opacity: 0, scale: DISTANCE.fold, transition: TRANSITION.micro },
        transition: TRANSITION.fast,
    },
    sheet: {
        initial: { y: '100%' },
        animate: { y: 0 },
        exit: { y: '100%', transition: TRANSITION.base },
        transition: TRANSITION.slow,
    },
} as const satisfies Record<string, MotionPreset>

export type MotionPresetName = keyof typeof MOTION

const UNFOLD_OFFSET = {
    bottom: { y: -DISTANCE.rise },
    top: { y: DISTANCE.rise },
    right: { x: -DISTANCE.rise },
    left: { x: DISTANCE.rise },
} as const

// MOTION.unfold for a menu placed on any side of its trigger: it still grows out of the trigger.
export function unfoldFrom(side: keyof typeof UNFOLD_OFFSET = 'bottom'): MotionPreset {
    const { opacity, scale } = MOTION.unfold.initial
    return { ...MOTION.unfold, initial: { opacity, scale, ...UNFOLD_OFFSET[side] } }
}

type SizeMotion = { initial: TargetAndTransition; animate: TargetAndTransition; exit: TargetAndTransition }

// What grows or folds (MOTION.widen, MOTION.collapse, a field's height) is cut by its own edge only while
// it moves: settled, a shadow or the foot of a tab reaches past it again.
export function clippedWhileMoving<P extends SizeMotion>(preset: P): P {
    return {
        ...preset,
        initial: { ...preset.initial, overflow: 'hidden' },
        animate: { ...preset.animate, transitionEnd: { ...preset.animate.transitionEnd, overflow: 'visible' } },
        exit: { ...preset.exit, overflow: 'hidden' },
    }
}

export const MOTION_PRESET_NAMES = Object.keys(MOTION) as MotionPresetName[]

// The content of a tab comes in from the side of the tab that was picked, and the one it replaces
// leaves the other way. `custom` is the direction of travel: 1 toward the reading end, -1 toward its
// start (flip it in a right-to-left locale). Spread on a keyed motion element inside
// `<AnimatePresence custom={direction}>`, with `custom={direction}` on the element too.
// A pane kept mounted behind the one on screen (a reply still streaming in it) never goes through
// AnimatePresence: `variants={SLIDE.variants} animate={shown ? 'shown' : 'kept'} custom={direction}`
// on a flex column. Put away, it leaves the same way and is hidden at the end; picked again, it comes
// in from the side it is picked from, wherever it was left. Direction 0 is a plain cross-fade.
const SLIDE_VARIANTS = {
    enter: (direction: number) => ({ opacity: 0, x: direction * DISTANCE.slide }),
    center: { opacity: 1, x: 0 },
    exit: (direction: number) => ({ opacity: 0, x: direction * -DISTANCE.slide, transition: TRANSITION.fast }),
    shown: (direction: number) => ({ display: 'flex', opacity: [0, 1], x: [direction * DISTANCE.slide, 0], transition: TRANSITION.base }),
    kept: (direction: number) => ({ opacity: 0, x: direction * -DISTANCE.slide, transition: TRANSITION.fast, transitionEnd: { display: 'none' } }),
} as const satisfies Variants

export const SLIDE = {
    variants: SLIDE_VARIANTS,
    initial: 'enter',
    animate: 'center',
    exit: 'exit',
    transition: TRANSITION.base,
} as const

// The highlight shared by a list's rows glides to the row under the pointer instead of blinking off one
// and on the next: `Glide` of the primitives draws it.
export const GLIDE = TRANSITION.fast

// A meter's bar grows from its start to what it measures as it comes in, then glides from one value
// to the next. Its width moves, not its scale, so the rounded ends keep their shape at any value:
// `<motion.span {...FILL} animate={{ width: `${percent}%` }} />`.
export const FILL = {
    initial: { width: '0%' },
    transition: TRANSITION.slow,
} as const

// A row's icon answers the hover with one small gesture of its own, held while the row is lit and
// undone when it leaves: a turn, a tilt or a lift, never a zoom.
// `<motion.span animate={lit ? ICON_POSES.tilt : ICON_REST} transition={ICON_MOVE} />`
export const ICON_POSES = {
    tilt: { rotate: -10 },
    lean: { rotate: 12 },
    turn: { rotate: 45 },
    rewind: { rotate: -40 },
    lift: { y: -1.5 },
    nudge: { x: 1.5 },
} as const satisfies Record<string, TargetAndTransition>

export type IconPose = keyof typeof ICON_POSES

export const ICON_REST = { rotate: 0, x: 0, y: 0 } as const satisfies TargetAndTransition

export const ICON_MOVE = TRANSITION.base

// A portrait standing on a pill hops off it under the pointer and lands back when it leaves:
// `animate={up ? HOP : LAND}`. It gathers a hair down before it rises and never passes the height it
// stands at. Reduced motion jumps to the last frame: it just stands up, or down.
const PERCH_HEIGHT = 10

export const HOP: TargetAndTransition = {
    y: [0, 1, -PERCH_HEIGHT],
    transition: { duration: DURATION.slow, ease: EASE.standard, times: [0, 0.25, 1] },
}

export const LAND: TargetAndTransition = {
    y: 0,
    transition: TRANSITION.slow,
}

// A count that just went up sends out one ring, which widens as it fades: once per arrival, never in a loop.
// `<motion.span key={arrivals} {...RING} className="absolute inset-0 rounded-full border" />`
export const RING = {
    initial: { opacity: 0.8, scale: 1 },
    animate: { opacity: 0, scale: 1.8 },
    transition: { duration: 0.8, ease: 'easeOut' },
} as const satisfies { initial: TargetAndTransition; animate: TargetAndTransition; transition: Transition }
