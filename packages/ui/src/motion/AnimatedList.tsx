'use client'

import { AnimatePresence, motion, PresenceContext, type Variants } from 'motion/react'
import { useContext, type ReactNode } from 'react'

import { cn } from '../cn'
import { MOTION } from './presets'
import { staggerDelay, TRANSITION } from './tokens'

const LIST: Variants = {
    hidden: {},
    shown: { transition: { delayChildren: (index: number) => staggerDelay(index) } },
}

const ITEM: Variants = {
    hidden: MOTION.rise.initial,
    shown: { ...MOTION.rise.animate, transition: TRANSITION.base },
}

// Items come in one after the other on the first paint, a new item rises in place, a removed one
// fades while the others close the gap. `appearOnMount={false}` for a list already on screen
// before (a refetch, a tab coming back). An `AnimatePresence initial={false}` above says the same.
export function AnimatedList({ as = 'div', appearOnMount = true, className, children }: { as?: 'div' | 'ul' | 'ol'; appearOnMount?: boolean; className?: string; children: ReactNode }) {
    const Container = motion[as]
    const appears = useContext(PresenceContext)?.initial !== false && appearOnMount
    return (
        <Container variants={LIST} initial="hidden" animate="shown" className={cn('relative', className)}>
            <AnimatePresence mode="popLayout" initial={appears}>
                {children}
            </AnimatePresence>
        </Container>
    )
}

export function AnimatedListItem({ as = 'div', className, children }: { as?: 'div' | 'li'; className?: string; children: ReactNode }) {
    const Item = motion[as]
    return (
        <Item layout="position" variants={ITEM} exit={MOTION.fade.exit} transition={{ layout: TRANSITION.base }} className={className}>
            {children}
        </Item>
    )
}
