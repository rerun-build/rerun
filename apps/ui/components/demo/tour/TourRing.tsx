import { BorderBeam } from '@rerun/ui'
import { MOTION, SPRING } from '@rerun/ui/motion'
import { motion } from 'motion/react'

import type { TourRect } from './useTourRect'

const PLACE = 'absolute top-0 left-0 rounded-xl'

/** The lit edge around what the tour points at, gliding from place to place over an app slightly dimmed. */
export function TourRing({ rect: { x, y, width, height } }: { rect: TourRect }) {
    const glide = { initial: false, animate: { x, y, width, height }, transition: SPRING.soft } as const
    return (
        <motion.div {...MOTION.fade} className="absolute inset-0">
            <motion.div {...glide} className={`${PLACE} shadow-[0_0_0_200vmax_rgb(0_0_0/0.3)]`} />
            <motion.div {...glide} className={`${PLACE} shadow-[0_0_24px_-2px_var(--brand)] ring-2 ring-brand`}>
                <BorderBeam tone="white" animated width={2} outset={2} />
            </motion.div>
        </motion.div>
    )
}
