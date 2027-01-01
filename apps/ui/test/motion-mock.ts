import { createElement, forwardRef, type ReactNode } from 'react'

// What motion/react becomes in a test that only needs the elements on the page: every motion.<tag> is
// the plain tag, without the props that only animate it, and the wrappers pass their children through.
// One component per tag, so a re-render never remounts what it draws.
const MOTION_ONLY = new Set(['initial', 'animate', 'exit', 'transition', 'variants', 'custom', 'layout', 'layoutId', 'mode', 'onAnimationComplete'])

type Options = {
    // What useReducedMotion answers.
    reducedMotion?: boolean
    // useIsPresent, for a test that drives the presence of an element itself.
    isPresent?: () => boolean
    // The real module, for a test that also reads what this mock does not replace.
    original?: object
}

export function motionMock({ reducedMotion = true, isPresent, original }: Options = {}) {
    const plain = (tag: string) => {
        const element = forwardRef<HTMLElement, Record<string, unknown>>((props, ref) => createElement(tag, { ...Object.fromEntries(Object.entries(props).filter(([key]) => !MOTION_ONLY.has(key))), ref }))
        element.displayName = `motion.${tag}`
        return element
    }
    const tags = new Map<string, ReturnType<typeof plain>>()
    const motion = new Proxy({}, { get: (_target, tag: string) => tags.get(tag) ?? tags.set(tag, plain(tag)).get(tag) })
    const passThrough = ({ children }: { children?: ReactNode }) => children
    return { useInView: () => false, ...original, motion, AnimatePresence: passThrough, LayoutGroup: passThrough, useReducedMotion: () => reducedMotion, ...(isPresent ? { useIsPresent: isPresent } : {}) }
}
