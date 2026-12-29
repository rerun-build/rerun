import { Easing, FadeIn, FadeInDown, FadeOut, FadeOutDown, FadeOutUp, LinearTransition, ZoomIn } from 'react-native-reanimated'

export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1)

export const MOTION = { fast: 160, base: 220 } as const

export const layoutTransition = LinearTransition.duration(MOTION.base).easing(EASE_OUT)

export const FADE_IN = FadeIn.duration(MOTION.base).easing(EASE_OUT)

export const FADE_OUT = FadeOut.duration(MOTION.fast).easing(EASE_OUT)

// A block of a conversation (a bubble just sent, a card waiting on an answer, a line above the composer)
// rises into place, and sinks back out.
export const RISE_IN_BLOCK = FadeInDown.duration(MOTION.base).easing(EASE_OUT)

export const SINK_OUT_BLOCK = FadeOutDown.duration(MOTION.fast).easing(EASE_OUT)

// A small mark that lands on what was just picked (the number of a photo).
export const POP_IN = ZoomIn.duration(MOTION.fast).easing(EASE_OUT)

// A count that changes: the new figure comes from below as the old one leaves by the top.
export const ROLL_IN = FadeInDown.duration(MOTION.fast).easing(EASE_OUT)

export const ROLL_OUT = FadeOutUp.duration(MOTION.fast).easing(EASE_OUT)

// A panel that takes the keyboard's place, at the pace of the keyboard itself.
export const PANEL_TRAVEL = { duration: 300, easing: EASE_OUT }
