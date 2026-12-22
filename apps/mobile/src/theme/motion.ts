import { Easing, FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'

export const EASE_OUT = Easing.bezier(0.22, 1, 0.36, 1)

export const MOTION = { fast: 160, base: 220 } as const

export const layoutTransition = LinearTransition.duration(MOTION.base).easing(EASE_OUT)

export const FADE_IN = FadeIn.duration(MOTION.base).easing(EASE_OUT)

export const FADE_OUT = FadeOut.duration(MOTION.fast).easing(EASE_OUT)
